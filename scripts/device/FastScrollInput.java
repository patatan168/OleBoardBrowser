/** 指を離さない往復経路と短いフリックを、検証アプリの画面に限定して送信する。 */
import android.app.UiAutomation;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONObject;

/** 短いフリックでもMOVEを省略せず、検証用スレッドだけへ入力するshell用ツール。 */
public final class FastScrollInput {
  private static java.lang.reflect.Method inject;
  private static volatile boolean focusLost;
  private static volatile String focusChangeDescription = "unknown window";
  private static void requireThread(UiAutomation automation, String expectedPackage) {
    AccessibilityNodeInfo root = automation.getRootInActiveWindow();
    // Fabricのcommit中に階層が一時的に取れない場合だけ待つ。別パッケージへは入力しない。
    for (int retry = 0; root == null && retry < 6; retry++) {
      SystemClock.sleep(50);
      root = automation.getRootInActiveWindow();
    }
    if (root == null || root.getPackageName() == null || !expectedPackage.contentEquals(root.getPackageName())) {
      throw new IllegalStateException("Focused package changed; no input sent");
    }
    boolean responseList = !root.findAccessibilityNodeInfosByText("勢いグラフ付きレススクロールバー").isEmpty();
    boolean homeListTest = !root.findAccessibilityNodeInfosByText("一覧スクロールバー").isEmpty()
        && !root.findAccessibilityNodeInfosByText("ホーム一覧検証").isEmpty();
    if ((!responseList && !homeListTest)
        || !root.findAccessibilityNodeInfosByText("メディアビューアーを閉じる").isEmpty()
        || !root.findAccessibilityNodeInfosByText("設定を閉じる").isEmpty()
        || !root.findAccessibilityNodeInfosByText("設定カテゴリーへ戻る").isEmpty()
        || !root.findAccessibilityNodeInfosByText("画面保護中").isEmpty()) {
      throw new IllegalStateException("Response list is not the active interaction surface");
    }
  }

  private static long send(UiAutomation automation, long down, int action, float x, float y) throws Exception {
    if (focusLost) throw new IllegalStateException("Focused package changed; input stopped: " + focusChangeDescription);
    long eventTime = SystemClock.uptimeMillis();
    MotionEvent event = MotionEvent.obtain(down, eventTime, action, x, y, 0);
    event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
    try {
      // Surfaceやウィンドウの終了待ちが短いMOVE列を押し延ばさないよう、テスト用overloadを使う。
      if (!(Boolean) inject.invoke(automation, event, false, false)) throw new IllegalStateException("Input injection failed");
    } finally { event.recycle(); }
    return eventTime;
  }

  /** 全MOVEを時間どおりに送る。配列の8要素目に座標列を指定すると、離指せず等間隔で各点を通る。 */
  private static JSONObject swipe(UiAutomation automation, JSONArray action) throws Exception {
    float x1 = (float) action.getDouble(0), y1 = (float) action.getDouble(1);
    float x2 = (float) action.getDouble(2), y2 = (float) action.getDouble(3);
    int duration = action.getInt(4);
    JSONArray path = action.optJSONArray(7);
    if (duration < 16 || duration > (path == null ? 1000 : 20000)) throw new IllegalArgumentException("duration outside test bounds");
    if (path != null && (path.length() < 2 || path.length() > 100)) throw new IllegalArgumentException("path outside test bounds");
    int moves = Math.max(4, duration / 4);
    long[] times = path == null ? null : new long[moves + 2];
    float[] xs = path == null ? null : new float[moves + 2];
    float[] ys = path == null ? null : new float[moves + 2];
    long down = SystemClock.uptimeMillis();
    long downBootNs = SystemClock.elapsedRealtimeNanos();
    long downSent = send(automation, down, MotionEvent.ACTION_DOWN, x1, y1);
    if (path != null) { times[0] = downSent; xs[0] = x1; ys[0] = y1; }
    try {
      for (int step = 1; step <= moves; step++) {
        long due = down + Math.round(duration * (double) step / moves);
        long delay = due - SystemClock.uptimeMillis();
        if (delay > 0) SystemClock.sleep(delay);
        float fraction = (float) step / moves;
        float x = x1 + (x2 - x1) * fraction, y = y1 + (y2 - y1) * fraction;
        if (path != null) {
          float position = fraction * (path.length() - 1);
          int segment = Math.min(path.length() - 2, (int) position);
          float within = position - segment;
          JSONArray from = path.getJSONArray(segment), to = path.getJSONArray(segment + 1);
          x = (float) (from.getDouble(0) + (to.getDouble(0) - from.getDouble(0)) * within);
          y = (float) (from.getDouble(1) + (to.getDouble(1) - from.getDouble(1)) * within);
        }
        long sent = send(automation, down, MotionEvent.ACTION_MOVE, x, y);
        if (path != null) { times[step] = sent; xs[step] = x; ys[step] = y; }
      }
      long upSent = send(automation, down, MotionEvent.ACTION_UP, x2, y2);
      if (path != null) { times[moves + 1] = upSent; xs[moves + 1] = x2; ys[moves + 1] = y2; }
    } catch (Exception error) {
      if (!focusLost) send(automation, down, MotionEvent.ACTION_CANCEL, x1, y1);
      throw error;
    }
    JSONObject result = new JSONObject().put("downUptimeMs", down).put("upUptimeMs", SystemClock.uptimeMillis()).put("downBootNs", downBootNs).put("upBootNs", SystemClock.elapsedRealtimeNanos()).put("moves", moves).put("requestedDurationMs", duration).put("pathPoints", path == null ? 2 : path.length()).put("input", action.optString(6, "content"));
    if (path != null) {
      JSONArray samples = new JSONArray();
      for (int i = 0; i < times.length; i++) samples.put(new JSONArray().put(times[i]).put(xs[i]).put(ys[i]));
      result.put("motionSamples", samples);
    }
    return result;
  }

  public static void main(String[] args) throws Exception {
    if (args.length != 2 || !args[0].startsWith("com.patatan168.oreboardbrowser.")) throw new IllegalArgumentException("validation package and plan file required");
    JSONArray plan = new JSONArray(new String(Files.readAllBytes(new File(args[1]).toPath()), StandardCharsets.UTF_8));
    if (plan.length() == 0 || plan.length() > 200) throw new IllegalArgumentException("plan must contain 1 to 200 gestures");
    Looper.prepareMainLooper();
    HandlerThread thread = new HandlerThread("scroll-input"); thread.start();
    Class<?> connectionType = Class.forName("android.app.IUiAutomationConnection");
    Object connection = Class.forName("android.app.UiAutomationConnection").getConstructor().newInstance();
    UiAutomation automation = (UiAutomation) UiAutomation.class.getConstructor(Looper.class, connectionType).newInstance(thread.getLooper(), connection);
    inject = UiAutomation.class.getMethod("injectInputEvent", InputEvent.class, boolean.class, boolean.class);
    try {
      UiAutomation.class.getMethod("connect", int.class).invoke(automation, UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
      automation.setOnAccessibilityEventListener(event -> {
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
            && event.getPackageName() != null && !args[0].contentEquals(event.getPackageName())) {
          focusChangeDescription = event.getPackageName() + "/" + event.getClassName() + " window=" + event.getWindowId();
          focusLost = true;
        }
      });
      long started = SystemClock.uptimeMillis();
      JSONArray events = new JSONArray();
      for (int index = 0; index < plan.length(); index++) {
        JSONArray action = plan.getJSONArray(index);
        if (SystemClock.uptimeMillis() - started + action.getInt(4) > 45000) throw new IllegalStateException("active input budget exceeded");
        requireThread(automation, args[0]);
        events.put(swipe(automation, action));
        int pause = action.optInt(5, 0);
        if (pause < 0 || pause > 1000) throw new IllegalArgumentException("pause outside test bounds");
        if (pause > 0) SystemClock.sleep(pause);
      }
      requireThread(automation, args[0]);
      System.out.println(events.toString());
    } finally {
      UiAutomation.class.getMethod("disconnect").invoke(automation);
      thread.quitSafely();
    }
  }
}
