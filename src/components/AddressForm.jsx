import { Field } from "./ui.jsx";

const EMPTY = { fullName: "", phone: "", line1: "", line2: "", city: "", region: "", postalCode: "", country: "" };

/** A delivery address. Controlled: `value` in, `onChange(next)` out. */
export default function AddressForm({ value, onChange }) {
  const address = { ...EMPTY, ...(value ?? {}) };
  const set = (key) => (event) => onChange({ ...address, [key]: key === "country" ? event.target.value.toUpperCase().slice(0, 2) : event.target.value });
  return (
    <div className="stack">
      <div className="grid-2">
        <Field label="Full name"><input value={address.fullName} onChange={set("fullName")} autoComplete="name" maxLength={100} required /></Field>
        <Field label="Phone"><input value={address.phone} onChange={set("phone")} autoComplete="tel" maxLength={30} inputMode="tel" /></Field>
      </div>
      <Field label="Address"><input value={address.line1} onChange={set("line1")} autoComplete="address-line1" maxLength={160} required /></Field>
      <Field label="Apartment, unit, building (optional)"><input value={address.line2} onChange={set("line2")} autoComplete="address-line2" maxLength={160} /></Field>
      <div className="grid-2">
        <Field label="City"><input value={address.city} onChange={set("city")} autoComplete="address-level2" maxLength={80} required /></Field>
        <Field label="Province or state"><input value={address.region} onChange={set("region")} autoComplete="address-level1" maxLength={80} /></Field>
      </div>
      <div className="grid-2">
        <Field label="Postal code"><input value={address.postalCode} onChange={set("postalCode")} autoComplete="postal-code" maxLength={20} required /></Field>
        <Field label="Country" hint="Two letters, like PH, US or GB"><input value={address.country} onChange={set("country")} autoComplete="country" maxLength={2} required pattern="[A-Z]{2}" /></Field>
      </div>
    </div>
  );
}
