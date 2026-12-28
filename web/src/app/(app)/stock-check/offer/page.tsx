import { PageHeader } from "@/components/ui";
import { OfferForm } from "./OfferForm";

export const metadata = { title: "Offer list · Sambhav Stock" };

export default function OfferPage() {
  return (
    <>
      <PageHeader title="Offer list" hint="Paste or upload a customer's enquiry and see, line by line, what you can offer from stock." />
      <OfferForm />
    </>
  );
}
