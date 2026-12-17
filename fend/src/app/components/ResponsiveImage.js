import { useState } from "react";

export default function ResponsiveImage({ as: Image = "img", variants, sizes, src, alt = "", onError, ...props }) {
  const [failedVariants, setFailedVariants] = useState(null);
  const base = variants?.base ?? variants?.path?.replace(/\.png$/, "");
  const widths = variants?.widths;

  if (!base || !widths?.length || failedVariants === variants) {
    return <Image {...props} alt={alt} src={src} onError={onError} />;
  }

  return (
    <picture style={{ display: "contents" }}>
      {["avif", "webp"].map((format) => (
        <source
          key={format}
          type={`image/${format}`}
          srcSet={widths.map((width) => `${base}-${width}.${format} ${width}w`).join(", ")}
          sizes={sizes}
        />
      ))}
      <Image {...props} alt={alt} src={src} onError={() => setFailedVariants(variants)} />
    </picture>
  );
}
