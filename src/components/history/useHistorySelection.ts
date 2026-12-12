/** 履歴とメモで共通の選択・期間入力を所有する。検索外の選択は保持し、消えた対象だけ除く。 */
import { useCallback, useEffect, useState } from "react";
/** 対象の識別子だけを受け取り、保存やリモート削除の仕様には関与しない。 */
export function useHistorySelection(visible: boolean, keys: readonly string[], filteredKeys: readonly string[]) {
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [periodVisible, setPeriodVisible] = useState(false);
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  useEffect(() => {
    if (!visible) {
      setSelectionMode(false);
      setSelectedKeys(new Set());
      setPeriodVisible(false);
      setPeriodFrom("");
      setPeriodTo("");
    }
  }, [visible]);
  useEffect(() => {
    setSelectedKeys((current) => {
      if (current.size === 0) return current;
      const existing = new Set(keys);
      const next = new Set([...current].filter((key) => existing.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [keys]);
  const toggleSelection = useCallback((key: string) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const toggleSelectAllFiltered = useCallback(() => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      const select = filteredKeys.some((key) => !next.has(key));
      for (const key of filteredKeys) {
        if (select) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }, [filteredKeys]);
  return {
    selectionMode,
    setSelectionMode,
    selectedKeys,
    setSelectedKeys,
    periodVisible,
    setPeriodVisible,
    periodFrom,
    setPeriodFrom,
    periodTo,
    setPeriodTo,
    allFilteredSelected: selectionMode && filteredKeys.length > 0 && filteredKeys.every((key) => selectedKeys.has(key)),
    toggleSelection,
    toggleSelectAllFiltered,
  };
}
