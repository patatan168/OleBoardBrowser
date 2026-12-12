package dev.ole.responsetextlayoutprobe;

import android.app.Instrumentation;
import android.os.Bundle;
import android.text.Layout;
import android.text.Spannable;
import android.text.TextPaint;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import com.facebook.react.common.mapbuffer.WritableMapBuffer;
import com.facebook.react.soloader.OpenSourceMergedSoMapping;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.facebook.react.views.text.ReactTextUpdate;
import com.facebook.react.views.text.ReactTextView;
import com.facebook.react.views.text.TextAttributeProps;
import com.facebook.react.views.text.TextLayoutManager;
import com.facebook.soloader.SoLoader;
import com.facebook.yoga.YogaMeasureMode;
import com.facebook.yoga.YogaMeasureOutput;

/**
 * 通常レス・分割本文・ポップアップ共通のRN計測とTextView描画で、末尾絵文字の行高を検証する。
 * Activityを開かず、本文・画面設定・ユーザーデータを変更しない。
 */
public final class ResponseTextLayoutProbe extends Instrumentation {
  private final StringBuilder output = new StringBuilder();
  private int cases;
  private int extraHeightBefore;
  private int mismatchAfter;

  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }

  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      SoLoader.init(getTargetContext(), OpenSourceMergedSoMapping.INSTANCE);
      DisplayMetricsHolder.initDisplayMetrics(getTargetContext());
      runOnMainSync(() -> {
        try { verify(); }
        catch (Throwable failure) { output.append(android.util.Log.getStackTraceString(failure)); mismatchAfter++; }
      });
      output.append("cases=").append(cases).append(" extraHeightBefore=").append(extraHeightBefore)
          .append(" mismatchAfter=").append(mismatchAfter).append('\n');
      output.append(mismatchAfter == 0 && cases > 0 ? "response text layout: PASS\n" : "response text layout: FAIL\n");
    } catch (Throwable failure) { output.append(android.util.Log.getStackTraceString(failure)); }
    result.putString("stream", output.toString());
    finish(mismatchAfter == 0 && cases > 0 ? -1 : 0, result);
  }

  /** 複合絵文字と文字サイズを変え、1px未満の幅差が行数へ影響する境界を通す。 */
  private void verify() {
    for (String emoji : new String[] {"😀", "👍🏽", "👨‍👩‍👧‍👦", "❤️", "🫩", "🙂‍↔️"}) {
      for (int fontSize : new int[] {15, 30, 39, 40, 45, 63}) {
        for (String prefix : new String[] {"テスト", ">>1\n本文", "長文の続き\n最後の行"}) check(prefix + emoji, fontSize);
      }
    }
  }

  /** Fragmentと基底属性を実際のレス本文と同じ値で組み立てる。 */
  private WritableMapBuffer attributed(String body, int fontSize) {
    WritableMapBuffer attributes = new WritableMapBuffer();
    attributes.put(TextAttributeProps.TA_KEY_FONT_SIZE, (double) fontSize);
    attributes.put(TextAttributeProps.TA_KEY_LINE_HEIGHT, Math.ceil(fontSize * 1.533));
    attributes.put(TextAttributeProps.TA_KEY_ALLOW_FONT_SCALING, false);
    WritableMapBuffer fragment = new WritableMapBuffer();
    fragment.put(TextLayoutManager.FR_KEY_STRING, body);
    fragment.put(TextLayoutManager.FR_KEY_TEXT_ATTRIBUTES, attributes);
    WritableMapBuffer fragments = new WritableMapBuffer(); fragments.put(0, fragment);
    WritableMapBuffer result = new WritableMapBuffer();
    result.put(TextLayoutManager.AS_KEY_FRAGMENTS, fragments);
    result.put(TextLayoutManager.AS_KEY_BASE_ATTRIBUTES, attributes);
    return result;
  }

  /** Yogaが確定した実幅を使う修正後の計測が、TextViewの実際の行高と一致するか調べる。 */
  private void check(String body, int fontSize) {
    WritableMapBuffer attributes = attributed(body, fontSize);
    WritableMapBuffer paragraph = new WritableMapBuffer();
    paragraph.put(TextLayoutManager.PA_KEY_TEXT_BREAK_STRATEGY, "highQuality");
    paragraph.put(TextLayoutManager.PA_KEY_HYPHENATION_FREQUENCY, "none");
    paragraph.put(TextLayoutManager.PA_KEY_INCLUDE_FONT_PADDING, true);
    Spannable text = TextLayoutManager.INSTANCE.getOrCreateSpannableForText(getTargetContext().getAssets(), attributes, null);
    TextPaint paint = new TextPaint(TextPaint.ANTI_ALIAS_FLAG); paint.setTextSize(fontSize);
    int desired = (int) Math.ceil(Layout.getDesiredWidth(text, paint));
    float density = getTargetContext().getResources().getDisplayMetrics().density;
    for (float fraction : new float[] {-1.25f, -0.75f, -0.49f, -0.25f, -0.01f, 0, 0.25f}) {
      float available = desired + fraction;
      int actualPixels = Math.round(available);
      long before = measure(attributes, paragraph, available, YogaMeasureMode.AT_MOST);
      double measuredDp = actualPixels / (double) density;
      float nativePixels = (float) ((float) measuredDp * density);
      if (nativePixels > actualPixels) measuredDp *= 1 - Math.pow(2, -22);
      float alignedPixels = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, (float) measuredDp, getTargetContext().getResources().getDisplayMetrics());
      long after = measure(attributes, paragraph, alignedPixels, YogaMeasureMode.EXACTLY);
      ReactTextView view = new ReactTextView(getTargetContext());
      view.setFontSize(fontSize); view.setIncludeFontPadding(true); view.setSpanned(text);
      view.setText(new ReactTextUpdate(text, -1, Gravity.LEFT, Layout.BREAK_STRATEGY_HIGH_QUALITY, Layout.JUSTIFICATION_MODE_NONE));
      view.measure(View.MeasureSpec.makeMeasureSpec(actualPixels, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(100000, View.MeasureSpec.AT_MOST));
      int drawn = view.getLayout().getHeight();
      int oldHeight = Math.round(YogaMeasureOutput.getHeight(before) * density);
      int newHeight = Math.round(YogaMeasureOutput.getHeight(after) * density);
      cases++;
      if (oldHeight > drawn) extraHeightBefore++;
      if (newHeight != drawn) {
        mismatchAfter++;
        output.append("mismatch body=").append(body).append(" width=").append(available)
            .append(" after=").append(newHeight).append(" drawn=").append(drawn).append('\n');
      }
    }
  }

  /** アプリに同梱されたRN自身のフォント計算を呼び、文字幅や行高の推定を複製しない。 */
  private long measure(WritableMapBuffer attributes, WritableMapBuffer paragraph, float width, YogaMeasureMode mode) {
    return TextLayoutManager.measureText(getTargetContext().getAssets(), attributes, paragraph, width, mode,
        Float.NaN, YogaMeasureMode.UNDEFINED, null, null);
  }
}
