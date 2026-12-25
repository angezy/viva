import { Box, Button, Stack, Tooltip, Typography } from "@mui/material";
import ProductPhoto from "../../components/ProductPhoto";
import { variantForModel } from "./productVariantLabels.mjs";

function optionSx(active) {
  return {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 1,
    borderColor: active ? "var(--color-primary)" : "var(--color-border)",
    boxShadow: active ? "inset 0 0 0 1px var(--color-primary)" : "none",
    bgcolor: "var(--color-surface)",
    color: "var(--color-text-primary)",
    textTransform: "none",
    "&:hover": { borderColor: "var(--color-primary)" },
    "&:focus-visible": { outline: "2px solid var(--color-primary)", outlineOffset: 2 },
  };
}

export default function ModelColorPicker({ groups, selectedVariantId, onSelect }) {
  const { models, colors, selections, colorHeading } = groups;
  const { model, color } = selections.get(selectedVariantId);
  const modelVariants = models.get(model);

  return (
    <Stack spacing={2}>
      <Box role="group" aria-labelledby="product-model-title">
        <Typography id="product-model-title" sx={{ mb: 0.9, fontSize: 14, fontWeight: 900 }}>
          Model <Box component="span" sx={{ color: "var(--color-text-secondary)", fontWeight: 500 }}>({model})</Box>
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          {[...models.keys()].sort().map((code) => (
            <Button
              key={code}
              type="button"
              variant="outlined"
              aria-pressed={code === model}
              onClick={() => onSelect(variantForModel(models.get(code), color).id)}
              sx={{ ...optionSx(code === model), px: 1.25 }}
            >
              {code}
            </Button>
          ))}
        </Stack>
      </Box>
      <Box role="group" aria-labelledby="product-color-title">
        <Typography id="product-color-title" sx={{ mb: 0.9, fontSize: 14, fontWeight: 900, overflowWrap: "anywhere" }}>
          {colorHeading} <Box component="span" sx={{ color: "var(--color-text-secondary)", fontWeight: 500 }}>({colors.get(color).name})</Box>
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
          {[...colors].map(([key, { name, image }]) => {
            const variant = modelVariants.get(key);
            const photo = variant?.image || image;
            const active = key === color;
            const label = variant ? name : `${name} is unavailable for ${model}`;
            return (
              <Tooltip key={key} title={label} arrow>
                <Button
                  type="button"
                  variant="outlined"
                  aria-label={label}
                  aria-disabled={!variant}
                  aria-pressed={active}
                  onClick={() => variant && onSelect(variant.id)}
                  sx={{
                    ...optionSx(active),
                    maxWidth: "100%",
                    ...(photo ? { p: 0.35, width: 56, height: 56 } : { overflowWrap: "anywhere", px: 1.25 }),
                    "&[aria-disabled='true']": { opacity: 0.45, cursor: "default", borderColor: "var(--color-border)" },
                  }}
                >
                  {photo ? <ProductPhoto src={photo} style={{ borderRadius: 7 }} /> : name}
                </Button>
              </Tooltip>
            );
          })}
        </Stack>
      </Box>
    </Stack>
  );
}
