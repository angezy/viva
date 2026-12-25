import { Country } from "country-state-city";

export const shippingCountryOptions = Country.getAllCountries()
  .map(({ isoCode, name }) => ({ code: isoCode, label: name }))
  .sort((a, b) => a.label.localeCompare(b.label));
