import { useState } from "react";
import { headerImage } from "./format.ts";

/** Steam's header image, or a plain tile when Steam has none. Decorative: the name is beside it. */
export function GameArt({ appId, className }: { appId: number; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={className} aria-hidden="true" />;
  return (
    <img
      className={className}
      src={headerImage(appId)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
