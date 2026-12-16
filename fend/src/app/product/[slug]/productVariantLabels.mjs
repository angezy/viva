function labelText(value) {
  return value.replace(/&(?:nbsp|#0*(?:32|160)|#x0*(?:20|a0));/gi, " ").replace(/\s+/g, " ").trim();
}

const leadingSeparators = /^[\s:/|–—-]+/;
const modelCode = "(AU|CH|CN|EU|JP|KR|UK|US)";
const modelSeparator = "[\\s:/,|_–—-]+";
const leadingModel = new RegExp(`^${modelCode}${modelSeparator}(.+)$`, "i");
const trailingModel = new RegExp(`^(.+?)${modelSeparator}${modelCode}$`, "i");
const colorWord = /\b(?:amber|apricot|beige|black|blue|bronze|brown|clear|cream|cyan|gold|gray|green|grey|ivory|lavender|navy|orange|pink|purple|red|rose|silver|teal|transparent|violet|white|yellow)\b/i;

function modelAndColor(label) {
  const first = label.match(leadingModel);
  if (first && colorWord.test(first[2])) return [first[1].toUpperCase(), first[2].trim()];
  const last = label.match(trailingModel);
  if (last && colorWord.test(last[1])) return [last[2].toUpperCase(), last[1].trim()];
  return null;
}

function optionAfterPrefix(name, prefix) {
  if (!prefix || !name.toLowerCase().startsWith(prefix.toLowerCase())) return "";
  const rest = name.slice(prefix.length);
  return leadingSeparators.test(rest) ? rest.replace(leadingSeparators, "") : "";
}

export function productVariantLabels(title, variants) {
  const productName = labelText(title);
  const names = variants.map(({ name }) => labelText(name));
  const options = names.map((name) => optionAfterPrefix(name, productName));
  let sharedPrefix = "";

  // Older imports can still repeat the supplier title after the storefront title changes.
  if (names.length > 1 && !options.some(Boolean)) {
    const words = names[0].split(" ");
    const sharedPrefixes = words.slice(1, -1)
      .map((_, index) => words.slice(0, index + 2).join(" "))
      .filter((prefix) => names.every((name) => optionAfterPrefix(name, prefix)));
    const titleWords = ` ${productName.toLowerCase()} `;
    sharedPrefix = sharedPrefixes.findLast((prefix) => titleWords.includes(` ${prefix.toLowerCase()} `))
      || sharedPrefixes.findLast((prefix) => names.every((name) => modelAndColor(optionAfterPrefix(name, prefix))))
      || sharedPrefixes.at(-1) || "";
  }

  return variants.map(({ sku }, index) =>
    options[index] || optionAfterPrefix(names[index], sharedPrefix) || names[index] || sku || `Variant ${index + 1}`);
}

export function groupProductVariants(title, variants, { isCjProduct = false } = {}) {
  // CJ imports create a product-level pricing row with a CJ-prefixed SKU.
  const options = isCjProduct ? variants.filter(({ name, sku }) =>
    labelText(name).toLowerCase() !== "default" || !/^CJ-\S+$/i.test(sku)) : variants;
  if (options.length < 2) return null;

  const models = new Map();
  const colors = new Map();
  const selections = new Map();

  for (const variant of options) {
    const option = modelAndColor(variant.label);
    if (!option) return null;

    const [model, name] = option;
    const color = name.toLowerCase();
    if (!models.has(model)) models.set(model, new Map());
    const modelVariants = models.get(model);
    if (modelVariants.has(color)) return null;

    modelVariants.set(color, variant);
    selections.set(variant.id, { model, color });

    const existingColor = colors.get(color);
    if (!existingColor || (!existingColor.image && variant.image)) {
      colors.set(color, { name: existingColor?.name ?? name, image: variant.image });
    }
  }

  const catheterProduct = /\b(?:catheters?|beauty instruments?|high[\s-]+frequency)\b/i;
  const colorHeading = catheterProduct.test(title) || variants.some(({ name }) => catheterProduct.test(name))
    ? "Catheter color" : "Color";
  return { models, colors, selections, colorHeading, variants: options };
}

export function variantForModel(variantsByColor, currentColor) {
  const matchingVariant = variantsByColor.get(currentColor);
  if (matchingVariant) return matchingVariant;
  const variants = [...variantsByColor.values()];
  return variants.find(({ stock }) => stock > 0) ?? variants[0];
}
