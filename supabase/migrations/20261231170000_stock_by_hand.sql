-- Stock entered by hand in the app: plates bought and plates sold, next to what comes from the stock sheets, the mill mail and the challans.
-- The stock book stays append-only. A wrong entry is taken back by a reversal, and v_movements shows the book without the entries that were taken back.

-- ---- who made each entry: filled in by the database for everything a signed-in person adds (by hand, from a challan, from a mill mail)
alter table public.stock_movements alter column created_by set default app.my_staff_id();
alter table public.lots alter column created_by set default app.my_staff_id();
alter table public.stock_movements add column by_hand boolean not null default false;
comment on column public.stock_movements.by_hand is 'Typed in by a person in the app (add_stock / sell_stock), not read from a sheet, mail or challan.';
create index stock_movements_by_hand on public.stock_movements (created_at desc) where by_hand;

-- ---- the book as it stands: without entries that were taken back, and without the reversals themselves. The balance is the same either way.
create view public.v_movements with (security_invoker = true) as
  select m.* from public.stock_movements m
   where m.movement_type <> 'reversal' and not exists (select 1 from public.stock_movements r where r.reverses_movement_id = m.id);
revoke all on public.v_movements from anon, authenticated;
grant select on public.v_movements to authenticated;

-- a text that goes into the note: one line, no separators of the note itself
create function app.note_part(p text, p_max int default 80) returns text language sql immutable set search_path to '' as $$
  select nullif(left(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[,;[:cntrl:]]+', ' ', 'g'), '\s+', ' ', 'g')), p_max), '')
$$;

create function app.require_stock_adder() returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform app.require_adder();
  if not app.can('stock') then raise exception 'Your login does not include Stock'; end if;
end $$;

-- a plain number from the form, or null; anything else is refused with the field's name
create function app.form_num(p text, p_what text) returns numeric language plpgsql immutable set search_path to '' as $$
declare v text := replace(btrim(coalesce(p, '')), ',', '');
begin
  if v = '' then return null; end if;
  if v !~ '^\d{1,9}(\.\d{1,4})?$' then raise exception '% must be a number', p_what; end if;
  return v::numeric;
end $$;

create function app.form_date(p text) returns date language plpgsql stable set search_path to '' as $$
declare d date; t date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if coalesce(p, '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose the date'; end if;
  begin d := p::date; exception when others then raise exception 'That date does not exist'; end;
  if d > t then raise exception 'The date is in the future'; end if;
  if d < date '2010-01-01' then raise exception 'The date is too long ago'; end if;
  return d;
end $$;

-- ---- plates bought. p = {book, tab, date, invoice, supplier, lines: [{thk, wid, len, nos, wt, typed, heat, plate, hsn, rate, link, plot, remark}]}
-- Things that look wrong but can be right (the same plate again, an unusual weight) are refused with "Please check: ..." until p_anyway.
create function public.add_stock(p jsonb, p_anyway boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  b public.stock_books; g record; x jsonb; n int := 0;
  v_tab text := btrim(coalesce(p ->> 'tab', '')); v_date date := app.form_date(p ->> 'date');
  v_inv text := app.note_part(p ->> 'invoice', 40); v_sup text := app.note_part(p ->> 'supplier', 80);
  v_thk numeric; v_wid numeric; v_len numeric; v_nos numeric; v_wt numeric; v_theo numeric; v_rate numeric;
  v_heat text; v_plate text; v_link text; v_plot text; v_remark text; v_yard uuid; v_lot uuid; v_no bigint; v_seq bigint; v_move uuid; v_was record;
  v_lots jsonb := '[]'; v_moves jsonb := '[]'; v_check text[] := '{}'; at text;
begin
  perform app.require_stock_adder();
  select * into b from public.stock_books where code = p ->> 'book' and active;
  if not found then raise exception 'Choose the stock book'; end if;
  -- the grade of a sheet tab is the grade most of its plates have; a tab of mixed grades cannot say
  if v_tab = 'MIX GRADE' then raise exception 'MIX GRADE holds many grades: choose the tab of the plate''s own grade'; end if;
  select l.grade_id, l.grade_raw into g from public.lots l join public.legacy_refs r on r.record_id = l.id and r.table_name = 'lots'
   where l.stock_book_id = b.id and replace(r.source_tab, ' AJ', ' A/J') = v_tab and l.grade_id is not null group by 1, 2 order by count(*) desc limit 1;
  if not found then raise exception 'Choose the grade'; end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') not between 1 and 40 then raise exception 'Enter between 1 and 40 plates at a time'; end if;

  for x in select * from jsonb_array_elements(p -> 'lines') loop
    n := n + 1; at := 'Plate ' || n || ': ';
    v_thk := app.form_num(x ->> 'thk', at || 'thickness'); v_wid := app.form_num(x ->> 'wid', at || 'width'); v_len := app.form_num(x ->> 'len', at || 'length');
    v_nos := app.form_num(x ->> 'nos', at || 'number of pieces'); v_wt := app.form_num(x ->> 'wt', at || 'weight'); v_rate := app.form_num(x ->> 'rate', at || 'rate');
    if coalesce(v_thk, 0) <= 0 or v_thk > 500 then raise exception '%write the thickness in mm', at; end if;
    if coalesce(v_wid, 0) <= 0 or v_wid > 6000 then raise exception '%write the width in mm', at; end if;
    if coalesce(v_len, 0) <= 0 or v_len > 30000 then raise exception '%write the length in mm', at; end if;
    if coalesce(v_nos, 0) < 1 or v_nos > 5000 or v_nos <> trunc(v_nos) then raise exception '%write how many pieces', at; end if;
    if coalesce(v_wt, 0) <= 0 then raise exception '%write the weight in kg', at; end if;
    v_heat := app.note_part(upper(x ->> 'heat'), 60); v_plate := app.note_part(upper(x ->> 'plate'), 60);
    if app.norm_text(coalesce(v_heat, '')) is null or app.norm_text(coalesce(v_heat, '')) = '' then v_heat := null; end if;
    if app.norm_text(coalesce(v_plate, '')) is null or app.norm_text(coalesce(v_plate, '')) = '' then v_plate := null; end if;
    if b.code = 'WB2' and v_plate is null then raise exception '%write the plate number (this book goes by plate number)', at; end if;
    if v_heat is null and v_plate is null then raise exception '%write the heat number or the plate number', at; end if;
    v_link := nullif(btrim(coalesce(x ->> 'link', '')), '');
    if v_link is not null and (v_link !~* '^https?://[^\s"<>]+$' or length(v_link) > 600) then raise exception '%the certificate link must start with https://', at; end if;
    v_plot := app.note_part(x ->> 'plot', 20); v_remark := nullif(left(btrim(regexp_replace(coalesce(x ->> 'remark', ''), '\s+', ' ', 'g')), 200), '');
    select id into v_yard from public.yards where upper(code) = upper(v_plot);

    v_theo := round(v_thk * v_wid * v_len * 0.000008 * v_nos, 2); -- the weight the way the stock sheet works it out
    if not p_anyway then
      if abs(v_wt - v_theo) > greatest(v_theo * 0.2, 5) then v_check := v_check || format('%sthe size gives about %s kg, but %s kg is written', at, round(v_theo), round(v_wt)); end if;
      select l.lot_no, l.receipt_date, s.full_name into v_was from public.lots l join public.v_movements m on m.lot_id = l.id and m.weight_kg > 0 left join public.staff s on s.id = l.created_by
       where l.stock_book_id = b.id and l.thickness_mm = v_thk and l.width_mm = v_wid and l.length_mm = v_len
         and (case when v_plate is not null then app.norm_text(l.plate_no) = app.norm_text(v_plate) else app.norm_text(l.heat_no) = app.norm_text(v_heat) end)
       order by l.lot_no desc limit 1;
      if found then v_check := v_check || format('%s%s of this size is already in the book, received %s%s', at, coalesce(v_plate, v_heat), to_char(v_was.receipt_date, 'DD-MM-YYYY'), coalesce(', added by ' || v_was.full_name, '')); end if;
    end if;

    insert into public.lots (stock_book_id, entity_id, origin, grade_id, grade_raw, thickness_mm, width_mm, length_mm, heat_no, plate_no, receipt_date, pieces_received,
                             invoice_weight_kg, theoretical_weight_kg, yard_id, hsn_code, remarks)
    values (b.id, b.owner_entity_id, 'purchase', g.grade_id, g.grade_raw, v_thk, v_wid, v_len, v_heat, v_plate, v_date, v_nos::int,
            case when coalesce((x ->> 'typed')::boolean, false) then v_wt end, case when coalesce((x ->> 'typed')::boolean, false) then v_theo else v_wt end,
            v_yard, app.note_part(x ->> 'hsn', 20), concat_ws('; ', 'Added by hand', 'bought from ' || v_sup, 'invoice ' || v_inv, v_remark))
    returning id, lot_no into v_lot, v_no;
    insert into public.legacy_refs (table_name, record_id, source_tab, raw)
    values ('lots', v_lot, v_tab, jsonb_strip_nulls(jsonb_build_object('by_hand', true, 'link', v_link, 'rate_per_kg', v_rate::text, 'purchase_inv', v_inv, 'supplier', v_sup)));
    insert into public.stock_movements (lot_id, movement_type, pieces, weight_kg, movement_date, by_hand, note)
    values (v_lot, 'receipt', v_nos::int, v_wt, v_date, true,
            'Added by hand: purchase' || coalesce(', invoice ' || v_inv, '') || coalesce(', from ' || v_sup, '') || coalesce(', plot ' || v_plot, '') || coalesce('; remark: ' || v_remark, ''))
    returning id, seq into v_move, v_seq;
    perform app.log_change('stock_added', 'stock_movements', v_move, null, jsonb_build_object('plate', v_no, 'number', coalesce(v_plate, v_heat), 'grade', g.grade_raw, 'size', concat_ws(' x ', v_thk::float8, v_wid::float8, v_len::float8), 'pieces', v_nos, 'kg', v_wt, 'date', v_date));
    v_lots := v_lots || to_jsonb(v_no); v_moves := v_moves || jsonb_build_object('id', v_move, 'seq', v_seq);
  end loop;
  if cardinality(v_check) > 0 then raise exception 'Please check: %', array_to_string(v_check, '. '); end if; -- nothing is kept
  return jsonb_build_object('plates', v_lots, 'entries', v_moves);
end $$;

-- ---- plates sold. p = {date, challan, invoice, buyer, lines: [{lot, pieces, kg, plot, remark}]} (lot = the plate's id)
create function public.sell_stock(p jsonb, p_anyway boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  x jsonb; l record; n int := 0; at text; v_date date := app.form_date(p ->> 'date');
  v_ch text := app.note_part(p ->> 'challan', 30); v_inv text := app.note_part(p ->> 'invoice', 40); v_buyer text := app.note_part(p ->> 'buyer', 80);
  v_pcs numeric; v_kg numeric; v_plot text; v_remark text; v_move uuid; v_seq bigint; v_lots jsonb := '[]'; v_moves jsonb := '[]'; v_check text[] := '{}'; v_was record; bal record;
begin
  perform app.require_stock_adder();
  if v_ch is null and v_inv is null then raise exception 'Write the challan number or the invoice number'; end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') not between 1 and 40 then raise exception 'Choose between 1 and 40 plates at a time'; end if;
  set constraints public.stock_movements_balance immediate;
  for x in select * from jsonb_array_elements(p -> 'lines') loop
    n := n + 1; at := 'Line ' || n || ': ';
    if coalesce(x ->> 'lot', '') !~* '^[0-9a-f-]{36}$' then raise exception '%choose the plate', at; end if;
    select id, lot_no, coalesce(plate_no, heat_no) as ident, receipt_date into l from public.lots where id = (x ->> 'lot')::uuid for update; -- two people cannot sell the same piece at once
    if not found then raise exception '%that plate does not exist', at; end if;
    select coalesce(sum(weight_kg), 0) as kg, coalesce(sum(pieces), 0) as pcs into bal from public.stock_movements where lot_id = l.id;
    v_pcs := app.form_num(x ->> 'pieces', at || 'number of pieces'); v_kg := app.form_num(x ->> 'kg', at || 'weight');
    if coalesce(v_pcs, 0) < 1 or v_pcs <> trunc(v_pcs) then raise exception '%write how many pieces', at; end if;
    if coalesce(v_kg, 0) <= 0 then raise exception '%write the weight in kg', at; end if;
    if bal.kg <= 0.5 and bal.pcs <= 0 then raise exception '%nothing is left of % (plate %)', at, l.ident, l.lot_no; end if;
    if bal.pcs > 0 and v_pcs > bal.pcs then raise exception '%only % pieces of % are left', at, bal.pcs, l.ident; end if;
    v_plot := app.note_part(x ->> 'plot', 20); v_remark := nullif(left(btrim(regexp_replace(coalesce(x ->> 'remark', ''), '\s+', ' ', 'g')), 200), '');
    if not p_anyway then
      if v_date < l.receipt_date then v_check := v_check || format('%s%s was received on %s, after this sale', at, l.ident, to_char(l.receipt_date, 'DD-MM-YYYY')); end if;
      select m.note, -m.weight_kg as kg, m.movement_date as d into v_was from public.v_movements m where m.lot_id = l.id and m.movement_type = 'sale'
         and ((v_ch is not null and m.note ~* ('(V\.?\s*NO\.?|Challan)\s*' || regexp_replace(v_ch, '([^A-Za-z0-9])', '\\\1', 'g') || '(?![A-Za-z0-9])'))
              or (v_ch is null and m.movement_date = v_date and abs(m.weight_kg + v_kg) < 1)) limit 1;
      if found then v_check := v_check || format('%s%s already has a sale of %s kg on %s%s', at, l.ident, round(v_was.kg), to_char(v_was.d, 'DD-MM-YYYY'), coalesce(' for challan ' || v_ch, '')); end if;
    end if;
    begin
      insert into public.stock_movements (lot_id, movement_type, pieces, weight_kg, movement_date, by_hand, note)
      values (l.id, 'sale', -least(v_pcs, greatest(bal.pcs, 0))::int, -v_kg, v_date, true,
              'Added by hand: sale' || coalesce(', invoice ' || v_inv, '') || coalesce(', V.NO ' || v_ch, '') || coalesce(', buyer ' || v_buyer, '') || coalesce(', plot ' || v_plot, '') || coalesce('; remark: ' || v_remark, ''))
      returning id, seq into v_move, v_seq;
    exception when check_violation then raise exception '%only % kg of % is left', at, round(bal.kg), l.ident;
    end;
    perform app.log_change('stock_sold', 'stock_movements', v_move, null, jsonb_build_object('plate', l.lot_no, 'number', l.ident, 'pieces', v_pcs, 'kg', v_kg, 'date', v_date, 'challan', v_ch, 'invoice', v_inv, 'buyer', v_buyer));
    v_lots := v_lots || to_jsonb(l.lot_no); v_moves := v_moves || jsonb_build_object('id', v_move, 'seq', v_seq);
  end loop;
  if cardinality(v_check) > 0 then raise exception 'Please check: %', array_to_string(v_check, '. '); end if;
  return jsonb_build_object('plates', v_lots, 'entries', v_moves);
end $$;

-- ---- taking an entry back. The one who made it may do so for ten minutes (a slip of the hand); after that the owner, an administrator or an approver.
create function public.remove_stock_entry(p_id uuid) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare m public.stock_movements; v_rev uuid; v_no bigint; v_ident text;
begin
  perform app.require_stock_adder();
  select * into m from public.stock_movements where id = p_id and by_hand and movement_type <> 'reversal';
  if not found then raise exception 'Only an entry made by hand can be removed here'; end if;
  if not (coalesce(app.my_role()::text, '') in ('owner', 'admin', 'approver') or (m.created_by = app.my_staff_id() and m.created_at > now() - interval '10 minutes')) then
    raise exception 'Only the owner, an administrator or an approver can remove this';
  end if;
  select lot_no, coalesce(plate_no, heat_no) into v_no, v_ident from public.lots where id = m.lot_id for update;
  if exists (select 1 from public.stock_movements where reverses_movement_id = m.id) then raise exception 'This entry was already removed'; end if;
  if m.weight_kg > 0 and exists (select 1 from public.v_movements where lot_id = m.lot_id and id <> m.id) then
    raise exception '% has sales on it. Remove those first', v_ident;
  end if;
  set constraints public.stock_movements_balance immediate;
  insert into public.stock_movements (lot_id, movement_type, pieces, weight_kg, movement_date, reverses_movement_id, note)
  values (m.lot_id, 'reversal', -m.pieces, -m.weight_kg, m.movement_date, m.id, 'Entry removed') returning id into v_rev;
  perform app.log_change('stock_entry_removed', 'stock_movements', m.id, jsonb_build_object('plate', v_no, 'number', v_ident, 'kind', m.movement_type, 'pieces', abs(m.pieces), 'kg', abs(m.weight_kg), 'date', m.movement_date, 'note', m.note));
  return v_rev;
end $$;

-- the Undo of a removal: the entry is written again as it was, with the person and time it had. For the one who removed it, for two minutes.
create function public.undo_stock_removal(p_reversal uuid) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare r public.stock_movements; m public.stock_movements; v_id uuid;
begin
  perform app.require_stock_adder();
  select * into r from public.stock_movements where id = p_reversal and movement_type = 'reversal' and created_by = app.my_staff_id() and created_at > now() - interval '2 minutes';
  if not found then raise exception 'It is too late to undo this'; end if;
  perform 1 from public.lots where id = r.lot_id for update;
  select * into m from public.stock_movements where id = r.reverses_movement_id and by_hand;
  if not found then raise exception 'Nothing to undo'; end if;
  if exists (select 1 from public.stock_movements where lot_id = m.lot_id and by_hand and movement_type = m.movement_type and created_at = m.created_at and seq > r.seq) then raise exception 'This was already put back'; end if;
  set constraints public.stock_movements_balance immediate;
  insert into public.stock_movements (lot_id, movement_type, pieces, weight_kg, movement_date, by_hand, note, created_by, created_at)
  values (m.lot_id, m.movement_type, m.pieces, m.weight_kg, m.movement_date, true, m.note, m.created_by, m.created_at) returning id into v_id;
  perform app.log_change('removal_undone', 'stock_movements', v_id, null, jsonb_build_object('entry', m.id));
  return v_id;
end $$;

-- the grade tabs a plate can be added to, for the form (the sheet tab of a plate is otherwise only readable by administrators)
create function public.stock_tabs() returns table (book text, tab text, grade text) language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform app.require_stock_adder();
  return query select distinct on (b.code, t.t) b.code, t.t, t.g from (
      select l.stock_book_id sb, replace(r.source_tab, ' AJ', ' A/J') t, l.grade_raw g, count(*) n from public.lots l join public.legacy_refs r on r.record_id = l.id and r.table_name = 'lots'
       where l.grade_id is not null group by 1, 2, 3) t join public.stock_books b on b.id = t.sb
     where b.active and t.t is not null and t.t <> 'MIX GRADE' order by b.code, t.t, t.n desc;
end $$;

revoke all on function app.note_part(text, int), app.require_stock_adder(), app.form_num(text, text), app.form_date(text) from public;
revoke all on function public.add_stock(jsonb, boolean), public.sell_stock(jsonb, boolean), public.remove_stock_entry(uuid), public.undo_stock_removal(uuid), public.stock_tabs() from public, anon;
grant execute on function public.add_stock(jsonb, boolean), public.sell_stock(jsonb, boolean), public.remove_stock_entry(uuid), public.undo_stock_removal(uuid), public.stock_tabs() to authenticated;
