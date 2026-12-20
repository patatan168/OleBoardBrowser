package expo.modules.androidscrollplaceholder;

import android.content.res.AssetManager;
import com.facebook.react.common.mapbuffer.WritableMapBuffer;
import com.facebook.react.views.text.TextAttributeProps;
import com.facebook.react.views.text.TextLayoutManager;
import com.facebook.yoga.YogaMeasureMode;
import com.facebook.yoga.YogaMeasureOutput;
import java.util.ArrayList;
import java.util.List;

/**
 * アプリと同じReact Nativeの文字計測で、ホームのスレッド行高をUIスレッド外で求める。
 * Javaを使い、React NativeのKotlin内部宣言に依存する箇所をこのファイルへ限定する。
 */
public final class HomeRowMeasurements {
  private HomeRowMeasurements() {}

  /**
   * 実際のタイトル幅・文字寸法と、行の余白から物理pixelに揃えた行高を返す。
   * @param assets アプリが使用するフォント資源。
   * @param titles 表示順のタイトル。本文の生成や保存は行わない。
   * @param widthDp スクロールバーを除いた行コンテナ幅。
   * @param density 端末の物理pixel密度。
   * @param separatorDp 表示側と同じ境界線の太さ。
   * @return 各タイトルの行高。文字計測の失敗は呼び出し元のPromiseへ伝える。
   */
  public static List<Double> measure(AssetManager assets, List<String> titles, double widthDp, double density, double separatorDp) {
    if (!Double.isFinite(widthDp) || widthDp <= 0 || !Double.isFinite(density) || density <= 0
        || !Double.isFinite(separatorDp) || separatorDp < 0 || titles.size() > 10000) {
      throw new IllegalArgumentException("Invalid home measurement dimensions");
    }
    long characters = 0;
    for (String title : titles) {
      characters += title.length();
      if (title.length() > 8192 || characters > 2000000) throw new IllegalArgumentException("Home titles exceed measurement limit");
    }
    long chevron = measureText(assets, "›", 24.0, null, true, false, 0, YogaMeasureMode.UNDEFINED);
    double textWidthDp = Math.max(1.0, widthDp - 32.0 - YogaMeasureOutput.getWidth(chevron));
    long meta = measureText(assets, "0", 12.0, 18.0, false, true, (float) (textWidthDp * density), YogaMeasureMode.EXACTLY);
    double chromeDp = YogaMeasureOutput.getHeight(meta) + 23.0 + separatorDp;
    List<Double> result = new ArrayList<>(titles.size());
    for (String title : titles) {
      long text = measureText(assets, title, 15.0, 20.0, false, false, (float) (textWidthDp * density), YogaMeasureMode.EXACTLY);
      double height = Math.max(52.0, YogaMeasureOutput.getHeight(text) + chromeDp);
      result.add(Math.round(height * density) / density);
    }
    return result;
  }

  /** React NativeのTextと同じ属性・改行設定を渡し、フォント計算を複製しない。 */
  private static long measureText(AssetManager assets, String text, double size, Double lineHeight,
      boolean includePadding, boolean bold, float width, YogaMeasureMode mode) {
    WritableMapBuffer attributes = new WritableMapBuffer();
    attributes.put(TextAttributeProps.TA_KEY_FONT_SIZE, size);
    attributes.put(TextAttributeProps.TA_KEY_ALLOW_FONT_SCALING, true);
    if (lineHeight != null) attributes.put(TextAttributeProps.TA_KEY_LINE_HEIGHT, lineHeight.doubleValue());
    if (bold) attributes.put(TextAttributeProps.TA_KEY_FONT_WEIGHT, "700");
    WritableMapBuffer fragment = new WritableMapBuffer();
    fragment.put(TextLayoutManager.FR_KEY_STRING, text);
    fragment.put(TextLayoutManager.FR_KEY_TEXT_ATTRIBUTES, attributes);
    WritableMapBuffer fragments = new WritableMapBuffer();
    fragments.put(0, fragment);
    WritableMapBuffer attributed = new WritableMapBuffer();
    attributed.put(TextLayoutManager.AS_KEY_FRAGMENTS, fragments);
    attributed.put(TextLayoutManager.AS_KEY_BASE_ATTRIBUTES, attributes);
    WritableMapBuffer paragraph = new WritableMapBuffer();
    paragraph.put(TextLayoutManager.PA_KEY_TEXT_BREAK_STRATEGY, "highQuality");
    paragraph.put(TextLayoutManager.PA_KEY_HYPHENATION_FREQUENCY, "none");
    paragraph.put(TextLayoutManager.PA_KEY_INCLUDE_FONT_PADDING, includePadding);
    return TextLayoutManager.measureText(assets, attributed, paragraph, width, mode, Float.NaN,
        YogaMeasureMode.UNDEFINED, null, null, null);
  }
}
