import android.app.UiAutomation;
import android.os.HandlerThread;
import android.os.Looper;
import android.graphics.Rect;
import android.util.Xml;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.StringWriter;
import org.xmlpull.v1.XmlSerializer;

/** アニメーションの停止を待たず、現在のアクセシビリティ階層を一度だけ取得する検証用ツール。 */
public final class UiSnapshot {
  private static void node(XmlSerializer xml, AccessibilityNodeInfo n) throws Exception {
    if (n == null || !n.isVisibleToUser()) return;
    Rect b = new Rect(); n.getBoundsInScreen(b);
    xml.startTag(null, "node");
    xml.attribute(null, "text", n.getText() == null ? "" : n.getText().toString());
    xml.attribute(null, "content-desc", n.getContentDescription() == null ? "" : n.getContentDescription().toString());
    xml.attribute(null, "class", n.getClassName() == null ? "" : n.getClassName().toString());
    xml.attribute(null, "scrollable", Boolean.toString(n.isScrollable()));
    xml.attribute(null, "clickable", Boolean.toString(n.isClickable()));
    xml.attribute(null, "checked", Boolean.toString(n.isChecked()));
    xml.attribute(null, "selected", Boolean.toString(n.isSelected()));
    xml.attribute(null, "enabled", Boolean.toString(n.isEnabled()));
    xml.attribute(null, "bounds", "["+b.left+","+b.top+"]["+b.right+","+b.bottom+"]");
    for (int i=0;i<n.getChildCount();i++) node(xml,n.getChild(i));
    xml.endTag(null,"node");
  }
  public static void main(String[] args) throws Exception {
    Looper.prepareMainLooper();
    HandlerThread thread = new HandlerThread("snapshot"); thread.start();
    Class<?> connectionType = Class.forName("android.app.IUiAutomationConnection");
    Object connection = Class.forName("android.app.UiAutomationConnection").getConstructor().newInstance();
    UiAutomation automation = (UiAutomation) UiAutomation.class.getConstructor(Looper.class,connectionType).newInstance(thread.getLooper(),connection);
    try {
      UiAutomation.class.getMethod("connect",int.class).invoke(automation,UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
      AccessibilityNodeInfo root = automation.getRootInActiveWindow();
      for (int i=0;root == null && i<20;i++) { android.os.SystemClock.sleep(50); root=automation.getRootInActiveWindow(); }
      if (root == null) throw new IllegalStateException("No active window");
      StringWriter output = new StringWriter(); XmlSerializer xml=Xml.newSerializer(); xml.setOutput(output);
      xml.startDocument("UTF-8",true); xml.startTag(null,"hierarchy"); node(xml,root); xml.endTag(null,"hierarchy"); xml.endDocument();
      System.out.println(output.toString());
    } finally {
      UiAutomation.class.getMethod("disconnect").invoke(automation); thread.quitSafely();
    }
  }
}
