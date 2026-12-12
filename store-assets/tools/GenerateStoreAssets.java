import java.awt.AlphaComposite;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Font;
import java.awt.FontFormatException;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import javax.imageio.ImageIO;

/** Google Play掲載用画像を、実機スクリーンショットから再現可能な形で生成する。 */
public final class GenerateStoreAssets {
  private static final File ROOT = new File("store-assets");
  private static final File SOURCES = new File(ROOT, "source-screens");
  private static final File OUTPUT = new File(ROOT, "final");
  private static final Color WHITE = new Color(246, 249, 255);
  private static final Color MUTED = new Color(188, 205, 229);
  private static final Color CYAN = new Color(57, 198, 232);
  private static final Font JP_FONT = loadFont();

  private GenerateStoreAssets() {}

  /** フィーチャー画像と携帯版スクリーンショットを生成する。 */
  public static void main(String[] args) throws IOException {
    OUTPUT.mkdirs();
    BufferedImage background = ImageIO.read(new File(ROOT, "brand-background.png"));
    BufferedImage icon = ImageIO.read(new File("assets/images/icon.png"));

    createFeatureGraphic(background, icon);
    createPhoneScreenshot(background, icon, "board-list-open2ch.png", "01-board-list.png",
        "好きな掲示板を", "ひとつのアプリで", "板一覧をすばやく切り替え");
    createPhoneScreenshot(background, icon, "settings-main.png", "02-settings.png",
        "表示も操作も", "自分好みに", "豊富な設定を分かりやすく整理");
    createPhoneScreenshot(background, icon, "theme-settings.png", "03-theme.png",
        "テーマを選んで", "もっと見やすく", "ライト・ダーク・自由配色に対応");
    createPhoneScreenshot(background, icon, "media-settings.png", "04-media.png",
        "画像・動画を", "快適に楽しむ", "表示サイズや保存先も細かく設定");
    createPhoneScreenshot(background, icon, "gesture-settings.png", "05-gestures.png",
        "操作をもっと", "すばやく", "ジェスチャーとフリックをカスタマイズ");
  }

  /** 1024x500のGoogle Playフィーチャー グラフィックを生成する。 */
  private static void createFeatureGraphic(BufferedImage background, BufferedImage icon) throws IOException {
    BufferedImage canvas = new BufferedImage(1024, 500, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = graphics(canvas);
    drawCover(g, background, 0, 0, 1024, 500);
    g.setColor(new Color(1, 7, 35, 142));
    g.fillRect(0, 0, 1024, 500);

    drawRoundedImage(g, icon, 58, 92, 172, 172, 38);
    g.setColor(CYAN);
    g.fillRoundRect(58, 286, 74, 8, 4, 4);
    drawText(g, "Ole Board Browser", 264, 171, 49, Font.BOLD, WHITE);
    drawText(g, "掲示板を、もっと見やすく。", 264, 231, 29, Font.BOLD, WHITE);
    drawText(g, "閲覧・検索・投稿を、あなた好みの操作で", 264, 277, 20, Font.PLAIN, MUTED);

    BufferedImage screen = ImageIO.read(new File(SOURCES, "board-list-open2ch.png"));
    drawPhone(g, screen, 780, 44, 238, 526, 27, 7);
    g.dispose();
    ImageIO.write(canvas, "png", new File(OUTPUT, "feature-graphic-1024x500.png"));
  }

  /** 1080x1920の縦長ストアスクリーンショットを生成する。 */
  private static void createPhoneScreenshot(
      BufferedImage background,
      BufferedImage icon,
      String sourceName,
      String outputName,
      String headline1,
      String headline2,
      String subhead) throws IOException {
    BufferedImage canvas = new BufferedImage(1080, 1920, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = graphics(canvas);
    drawCover(g, background, 0, 0, 1080, 1920);
    g.setColor(new Color(1, 7, 35, 172));
    g.fillRect(0, 0, 1080, 1920);

    BufferedImage screen = ImageIO.read(new File(SOURCES, sourceName));
    drawPhone(g, screen, 94, 480, 892, 1960, 54, 10);

    drawIdentity(g, icon);
    // 一部のJava2D環境で最初の小サイズ描画が欠ける場合に備え、同一位置へ再描画する。
    drawIdentity(g, icon);
    g.setColor(CYAN);
    g.fillRoundRect(76, 188, 94, 9, 5, 5);
    drawText(g, headline1, 76, 276, 62, Font.BOLD, WHITE);
    drawText(g, headline2, 76, 350, 62, Font.BOLD, WHITE);
    drawText(g, subhead, 78, 415, 25, Font.PLAIN, MUTED);
    g.dispose();
    ImageIO.write(canvas, "png", new File(OUTPUT, outputName));
  }

  /** ストア画像上部へアプリアイコンと製品名を描画する。 */
  private static void drawIdentity(Graphics2D g, BufferedImage icon) {
    drawRoundedImage(g, icon, 76, 70, 78, 78, 18);
    drawText(g, "Ole Board Browser", 176, 122, 27, Font.BOLD, WHITE);
  }

  /** 影と縁取りを付けて実機画面を端末枠内へ描画する。 */
  private static void drawPhone(
      Graphics2D g, BufferedImage screen, int x, int y, int width, int height, int radius, int border) {
    g.setColor(new Color(0, 0, 0, 92));
    g.fillRoundRect(x + 14, y + 22, width, height, radius * 2, radius * 2);
    g.setColor(new Color(211, 231, 255, 185));
    g.fillRoundRect(x - border, y - border, width + border * 2, height + border * 2,
        radius * 2 + border, radius * 2 + border);

    Shape previousClip = g.getClip();
    g.setClip(new RoundRectangle2D.Double(x, y, width, height, radius * 2, radius * 2));
    int sourceTop = Math.min(107, screen.getHeight() - 1);
    double scale = (double) width / screen.getWidth();
    int scaledHeight = (int) Math.round((screen.getHeight() - sourceTop) * scale);
    g.drawImage(
        screen,
        x,
        y,
        x + width,
        y + scaledHeight,
        0,
        sourceTop,
        screen.getWidth(),
        screen.getHeight(),
        null);
    g.setClip(previousClip);
  }

  /** 画像を角丸で切り抜いて描画する。 */
  private static void drawRoundedImage(Graphics2D g, BufferedImage image, int x, int y, int width, int height, int radius) {
    Shape previousClip = g.getClip();
    g.setClip(new RoundRectangle2D.Double(x, y, width, height, radius * 2, radius * 2));
    g.drawImage(image, x, y, width, height, null);
    g.setClip(previousClip);
  }

  /** 縦横比を維持したまま描画領域を覆うように画像を切り抜く。 */
  private static void drawCover(Graphics2D g, BufferedImage image, int x, int y, int width, int height) {
    double scale = Math.max((double) width / image.getWidth(), (double) height / image.getHeight());
    int scaledWidth = (int) Math.ceil(image.getWidth() * scale);
    int scaledHeight = (int) Math.ceil(image.getHeight() * scale);
    int drawX = x + (width - scaledWidth) / 2;
    int drawY = y + (height - scaledHeight) / 2;
    g.drawImage(image, drawX, drawY, scaledWidth, scaledHeight, null);
  }

  /** 指定した日本語をベースライン位置へ描画する。 */
  private static void drawText(Graphics2D g, String text, int x, int baseline, int size, int style, Color color) {
    g.setFont(JP_FONT.deriveFont(style, (float) size));
    g.setColor(color);
    g.drawString(text, x, baseline);
  }

  /** 高品質な補間と文字描画を有効にした描画コンテキストを返す。 */
  private static Graphics2D graphics(BufferedImage image) {
    Graphics2D g = image.createGraphics();
    g.setComposite(AlphaComposite.SrcOver);
    g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
    g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
    g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
    g.setStroke(new BasicStroke(1f));
    return g;
  }

  /** 日本語表示に利用する同梱済みシステムフォントを読み込む。 */
  private static Font loadFont() {
    try {
      return Font.createFont(Font.TRUETYPE_FONT, new File("/usr/share/fonts/opentype/ipafont-gothic/ipagp.ttf"));
    } catch (FontFormatException | IOException error) {
      throw new IllegalStateException("日本語フォントを読み込めませんでした", error);
    }
  }
}
