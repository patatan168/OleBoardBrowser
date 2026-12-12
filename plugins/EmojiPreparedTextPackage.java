package com.patatan168.oreboardbrowser;

import android.os.Build;
import android.text.Spannable;
import androidx.emoji2.text.EmojiCompat;
import com.facebook.react.BaseReactPackage;
import com.facebook.react.ReactPackage;
import com.facebook.react.ViewManagerOnDemandReactPackage;
import com.facebook.react.bridge.ModuleSpec;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import com.facebook.react.shell.MainReactPackage;
import com.facebook.react.uimanager.ViewManager;
import com.facebook.react.views.text.PreparedLayoutTextViewManager;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/** 古いOSの絵文字補完を計測前のSpannableへ適用する。 */
final class EmojiPreparedTextPackage extends BaseReactPackage implements ViewManagerOnDemandReactPackage {
  private static final String REACT_TEXT = "RCTText";
  private final MainReactPackage delegate;

  private EmojiPreparedTextPackage(MainReactPackage delegate) {
    this.delegate = delegate;
  }

  /** ロードを早め、間に合わない起動ではReact Native標準のTextViewが補完を担当する。 */
  static void startEmojiLoad() {
    if (isSupported() && EmojiCompat.isConfigured()) {
      EmojiCompat compat = EmojiCompat.get();
      if (compat.getLoadState() == EmojiCompat.LOAD_STATE_DEFAULT) compat.load();
    }
  }

  /** ロードが間に合った起動だけ、従来の絵文字補完と同じフォントを組版で使う。 */
  static boolean isReady() {
    return isSupported() && EmojiCompat.isConfigured()
        && EmojiCompat.get().getLoadState() == EmojiCompat.LOAD_STATE_SUCCEEDED;
  }

  private static boolean isSupported() {
    return Build.VERSION.SDK_INT >= 35 && Build.VERSION.SDK_INT < 37;
  }

  /** 標準パッケージの登録順を維持し、RCTTextの生成だけを差し替える。 */
  static void install(List<ReactPackage> packages) {
    if (!isSupported()) return;
    for (int i = 0; i < packages.size(); i++) {
      ReactPackage entry = packages.get(i);
      if (entry instanceof MainReactPackage) {
        packages.set(i, new EmojiPreparedTextPackage((MainReactPackage) entry));
        return;
      }
    }
    throw new IllegalStateException("MainReactPackage is required to prepare emoji text");
  }

  @Override
  public NativeModule getModule(String name, ReactApplicationContext context) {
    return delegate.getModule(name, context);
  }

  @Override
  public ReactModuleInfoProvider getReactModuleInfoProvider() {
    return delegate.getReactModuleInfoProvider();
  }

  @Override
  protected List<ModuleSpec> getViewManagers(ReactApplicationContext context) {
    List<ModuleSpec> managers = new ArrayList<>();
    for (String name : delegate.getViewManagerNames(context)) {
      managers.add(ModuleSpec.viewManagerSpec(() -> createViewManager(context, name)));
    }
    return managers;
  }

  @Override
  public Collection<String> getViewManagerNames(ReactApplicationContext context) {
    return delegate.getViewManagerNames(context);
  }

  @Override
  public ViewManager<?, ?> createViewManager(ReactApplicationContext context, String name) {
    if (REACT_TEXT.equals(name) && ReactNativeFeatureFlags.enablePreparedTextLayout()) {
      return new PreparedLayoutTextViewManager(EmojiPreparedTextPackage::replaceMissingEmoji);
    }
    return delegate.createViewManager(context, name);
  }

  /** ASCIIと絵文字を含まない日本語の範囲だけを除外する。キーキャップや異体字セレクタはEmojiCompatへ渡す。 */
  private static void replaceMissingEmoji(Spannable text) {
    for (int i = 0, length = text.length(); i < length; i++) {
      char value = text.charAt(i);
      if (value <= 0x007f || (value >= 0x3000 && value <= 0x302f)
          || (value >= 0x3040 && value <= 0x30ff) || (value >= 0x3400 && value <= 0x4dbf)
          || (value >= 0x4e00 && value <= 0x9fff)) {
        continue;
      }
      EmojiCompat.get().process(text);
      return;
    }
  }
}
