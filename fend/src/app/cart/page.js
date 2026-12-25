import CartPageClient from "./CartPageClient";
import { shippingCountryOptions } from "../lib/shippingCountriesServer";

export default function CartPage() {
  return <CartPageClient countryOptions={shippingCountryOptions} />;
}
