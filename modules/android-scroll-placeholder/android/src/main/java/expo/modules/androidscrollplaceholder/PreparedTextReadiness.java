package expo.modules.androidscrollplaceholder;

import android.view.View;
import com.facebook.react.views.text.PreparedLayoutTextView;

/** Native TextViewと同じ走査で、準備済み文字の幅・高さと組版を確認する。 */
final class PreparedTextReadiness {
  private PreparedTextReadiness() {}

  static final int NOT_PREPARED_TEXT = Integer.MIN_VALUE;

  static int count(View view) {
    if (!(view instanceof PreparedLayoutTextView)) return NOT_PREPARED_TEXT;
    CharSequence content = ((PreparedLayoutTextView) view).getText();
    if (content == null) return view.getWidth() > 0 && view.getHeight() > 0 ? -1 : 0;
    if (content.length() == 0) return 0;
    return view.getWidth() > 0 && view.getHeight() > 0 ? 1 : -1;
  }
}
