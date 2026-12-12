import type { HaruhiAuthSession } from "@/functions/post/haruhiAuthStorage";

export type HaruhiAuthPanelProps = {
  url: string;
  onCancel: () => void;
  onAuthenticated: (session: HaruhiAuthSession) => void;
};
