import type { HaruhiAuthPanelProps } from "./HaruhiAuthPanel.types";

/** Webでは従来の外部ブラウザ認証を使うため、ネイティブ認証パネルは描画しない。 */
export function HaruhiAuthPanel(_props: HaruhiAuthPanelProps) {
  return null;
}
