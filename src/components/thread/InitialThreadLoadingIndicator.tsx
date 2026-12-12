/** 初回の配置マスクを保ち、短い表示準備ではスピナーを点滅させない。 */
import { DeferredActivityIndicator } from "@/components/common/DeferredActivityIndicator";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";

/** 可視レスの準備が長引く場合だけ、初回マスク内のスピナーを表示する。 */
export function InitialThreadLoadingIndicator({ color }: { color: string }) {
  return (
    <DeferredActivityIndicator
      color={color}
      size="large"
      onLayout={() => traceThreadLayout("initial-spinner-layout")}
    />
  );
}
