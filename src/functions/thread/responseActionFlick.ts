export const RESPONSE_ACTION_FLICK_DIRECTIONS = ["up", "left", "right", "down"] as const;
export type ResponseActionFlickDirection = (typeof RESPONSE_ACTION_FLICK_DIRECTIONS)[number];

export const RESPONSE_ACTION_FLICK_OPTIONS = [
  { value: "asciiArt", label: "AA切替" },
  { value: "ng", label: "NG" },
  { value: "reply", label: "返信" },
  { value: "ownPost", label: "自分レス" },
  { value: "copy", label: "コピー" },
  { value: "alias", label: "名前付け" },
  { value: "more", label: "その他" },
] as const;

export type ResponseActionFlickAction = (typeof RESPONSE_ACTION_FLICK_OPTIONS)[number]["value"];
export type ResponseActionFlickMapping = Record<ResponseActionFlickDirection, ResponseActionFlickAction>;

export type ResponseActionFlickGesture = {
  originX: number;
  originY: number;
  paletteLeft: number;
  paletteTop: number;
  direction: ResponseActionFlickDirection | null;
  phase: "active" | "committed" | "menu";
  commitId: number;
};

export type ResponseActionFlickPointer = {
  pageX: number;
  pageY: number;
};

export type ResponseActionFlickPointerInput =
  | ResponseActionFlickPointer
  | { currentTarget?: unknown; nativeEvent: ResponseActionFlickPointer };

/** React NativeとGesture Handlerの入力から画面座標を揃える。 */
export function getResponseActionFlickPointer(input: ResponseActionFlickPointerInput): ResponseActionFlickPointer {
  return "nativeEvent" in input ? input.nativeEvent : input;
}

export const DEFAULT_RESPONSE_ACTION_FLICK_MAPPING: ResponseActionFlickMapping = {
  up: "asciiArt",
  left: "ng",
  right: "reply",
  down: "more",
};

const VALID_ACTIONS = new Set<ResponseActionFlickAction>(RESPONSE_ACTION_FLICK_OPTIONS.map((option) => option.value));
const PALETTE_ACTION_WIDTH = 103;
const PALETTE_ACTION_HEIGHT = 68;
const PALETTE_ACTION_RADIUS = PALETTE_ACTION_HEIGHT / 2;
const PALETTE_WIDTH = 292;
const PALETTE_HEIGHT = 224;
const PALETTE_EDGE_INSET = 8;
const PALETTE_ACTION_CENTERS: ReadonlyArray<{
  direction: ResponseActionFlickDirection;
  x: number;
  y: number;
}> = [
  { direction: "up", x: 0, y: -74 },
  { direction: "left", x: -90.5, y: 0 },
  { direction: "right", x: 90.5, y: 0 },
  { direction: "down", x: 0, y: 74 },
];

export type ResponseActionFlickPalettePosition = {
  left: number;
  top: number;
};

/** 長押し開始時の画面サイズで、フリックパレットの表示座標を一度だけ確定する。 */
export function getResponseActionFlickPalettePosition(
  originX: number,
  originY: number,
  windowWidth: number,
  windowHeight: number,
): ResponseActionFlickPalettePosition {
  return {
    left: Math.max(
      PALETTE_EDGE_INSET,
      Math.min(windowWidth - PALETTE_WIDTH - PALETTE_EDGE_INSET, originX - PALETTE_WIDTH / 2),
    ),
    top: Math.max(
      PALETTE_EDGE_INSET,
      Math.min(windowHeight - PALETTE_HEIGHT - PALETTE_EDGE_INSET, originY - PALETTE_HEIGHT / 2),
    ),
  };
}

/** 角丸ボタンの実表示領域に、原点からの移動先が含まれるか判定する。 */
function isInsidePaletteAction(dx: number, dy: number, centerX: number, centerY: number): boolean {
  const localX = Math.abs(dx - centerX);
  const localY = Math.abs(dy - centerY);
  if (localY > PALETTE_ACTION_RADIUS) return false;
  const straightHalfWidth = PALETTE_ACTION_WIDTH / 2 - PALETTE_ACTION_RADIUS;
  if (localX <= straightHalfWidth) return true;
  const roundedX = localX - straightHalfWidth;
  return roundedX * roundedX + localY * localY <= PALETTE_ACTION_RADIUS * PALETTE_ACTION_RADIUS;
}

/** 保存済みの方向割り当てを検証し、不正な項目だけ既定値へ戻す。 */
export function normalizeResponseActionFlickMapping(value: unknown): ResponseActionFlickMapping {
  if (!value || typeof value !== "object") return DEFAULT_RESPONSE_ACTION_FLICK_MAPPING;
  const stored = value as Partial<Record<ResponseActionFlickDirection, unknown>>;
  return Object.fromEntries(
    RESPONSE_ACTION_FLICK_DIRECTIONS.map((direction) => {
      const action = stored[direction];
      return [
        direction,
        typeof action === "string" && VALID_ACTIONS.has(action as ResponseActionFlickAction)
          ? (action as ResponseActionFlickAction)
          : DEFAULT_RESPONSE_ACTION_FLICK_MAPPING[direction],
      ];
    }),
  ) as ResponseActionFlickMapping;
}

/** 操作の重複を避けるため、既存方向と選択方向の割り当てを交換する。 */
export function assignResponseActionFlick(
  mapping: ResponseActionFlickMapping,
  direction: ResponseActionFlickDirection,
  action: ResponseActionFlickAction,
): ResponseActionFlickMapping {
  if (mapping[direction] === action) return mapping;
  const duplicateDirection = RESPONSE_ACTION_FLICK_DIRECTIONS.find(
    (candidate) => candidate !== direction && mapping[candidate] === action,
  );
  if (!duplicateDirection) return { ...mapping, [direction]: action };
  return {
    ...mapping,
    [direction]: action,
    [duplicateDirection]: mapping[direction],
  };
}

/** 移動先が実際の上下左右ボタン内にある場合だけ、その方向を返す。 */
export function resolveResponseActionFlickDirection(
  dx: number,
  dy: number,
  minimumDistance: number,
): ResponseActionFlickDirection | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(minimumDistance)) return null;
  const horizontalDistance = Math.abs(dx);
  const verticalDistance = Math.abs(dy);
  if (Math.max(horizontalDistance, verticalDistance) < Math.max(0, minimumDistance)) return null;
  return PALETTE_ACTION_CENTERS.find((target) => isInsidePaletteAction(dx, dy, target.x, target.y))?.direction ?? null;
}

/** 画面端で移動したパレット位置を考慮し、実際のボタン内にある指の方向だけを返す。 */
export function resolveResponseActionFlickDirectionAtPosition(
  pointerX: number,
  pointerY: number,
  originX: number,
  originY: number,
  windowWidth: number,
  windowHeight: number,
  minimumDistance: number,
): ResponseActionFlickDirection | null {
  if (![pointerX, pointerY, originX, originY, windowWidth, windowHeight].every(Number.isFinite)) return null;
  const { left, top } = getResponseActionFlickPalettePosition(originX, originY, windowWidth, windowHeight);
  return resolveResponseActionFlickDirectionAtPalettePosition(pointerX, pointerY, left, top, minimumDistance);
}

/** 長押し開始時に固定したパレット座標を基準に、現在の指がある方向を返す。 */
export function resolveResponseActionFlickDirectionAtPalettePosition(
  pointerX: number,
  pointerY: number,
  paletteLeft: number,
  paletteTop: number,
  minimumDistance: number,
): ResponseActionFlickDirection | null {
  if (![pointerX, pointerY, paletteLeft, paletteTop].every(Number.isFinite)) return null;
  return resolveResponseActionFlickDirection(
    pointerX - (paletteLeft + PALETTE_WIDTH / 2),
    pointerY - (paletteTop + PALETTE_HEIGHT / 2),
    minimumDistance,
  );
}
