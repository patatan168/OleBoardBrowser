/** Reactの状態とeffectを最小限再現し、画面のイベントと生成要素を観測する。ネイティブ描画は対象外。 */
export function componentFixture() {
  let slots = [],
    cursor = 0,
    dirty = false,
    active;
  const effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) {
        const slot = { value: typeof initial === "function" ? initial() : initial };
        slot.set = (next) => {
          const value = typeof next === "function" ? next(slot.value) : next;
          if (!Object.is(value, slot.value)) {
            slot.value = value;
            dirty = true;
          }
        };
        slots[index] = slot;
      }
      return [slots[index].value, slots[index].set];
    },
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useMemo(run, deps) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: run() };
      return slots[index].value;
    },
    useCallback(run, deps) {
      return react.useMemo(() => run, deps);
    },
    useEffect(run, deps) {
      const index = cursor++;
      if (same(slots[index]?.deps, deps)) return;
      effects.push(() => {
        slots[index]?.cleanup?.();
        slots[index] = { deps, cleanup: run() };
      });
    },
  };
  const element = (type, props) => ({ type, props: props ?? {} });
  const jsx = { jsx: element, jsxs: element, Fragment: "Fragment" };
  const nodes = (node, all = []) => {
    if (Array.isArray(node))
      node.forEach((child) => {
        nodes(child, all);
      });
    else if (node && typeof node === "object") {
      all.push(node);
      nodes(node.props?.children, all);
    }
    return all;
  };
  return {
    react,
    jsx,
    nodes,
    render(Component, props) {
      if (active !== Component) {
        slots.forEach((slot) => {
          slot?.cleanup?.();
        });
        slots = [];
        active = Component;
      }
      let result,
        attempts = 0;
      do {
        if (++attempts > 20) throw Error("render did not settle");
        dirty = false;
        cursor = 0;
        result = Component(props);
        while (effects.length) effects.shift()();
      } while (dirty);
      return result;
    },
  };
}
