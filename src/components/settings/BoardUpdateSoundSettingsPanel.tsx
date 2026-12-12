import { Button, Column, Host, Row, Switch } from "@expo/ui";
import * as DocumentPicker from "expo-document-picker";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { deleteBoardSound, importBoardSound } from "@/functions/board/boardSoundFile";
import {
  getBoardSoundSnapshot,
  playBoardUpdateSound,
  stopBoardUpdateSound,
  subscribeBoardSound,
} from "@/functions/board/boardUpdateSound";
import { type BoardUpdateSoundSettings, MAX_BOARD_SOUND_BYTES } from "@/functions/board/boardUpdateSoundPolicy";
import { loadBoardUpdateSoundSettings, saveBoardUpdateSoundSettings } from "@/functions/board/boardUpdateSoundSettings";

/** 板の新着通知音を設定し、有効化前にも標準音・取り込んだ音楽を試聴できる。 */
export function BoardUpdateSoundSettingsPanel() {
  const { isDark } = useAppTheme();
  const [settings, setSettings] = useState<BoardUpdateSoundSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [controlsWidth, setControlsWidth] = useState(0);
  const busyRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const playback = useSyncExternalStore(subscribeBoardSound, getBoardSoundSnapshot, getBoardSoundSnapshot);

  useEffect(() => {
    let active = true;
    void loadBoardUpdateSoundSettings()
      .then((stored) => {
        if (active) setSettings(stored);
      })
      .catch(() => {
        if (active) setMessage("通知音の設定を読み込めませんでした");
      });
    return () => {
      active = false;
      stopBoardUpdateSound();
    };
  }, []);

  /** 音を止め、ファイル選択と保存の連打を抑止する。 */
  async function change(operation: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    stopBoardUpdateSound();
    try {
      await operation();
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "設定を保存できませんでした");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** 設定の保存が成功するまで以前の音源を保持する。 */
  async function save(next: BoardUpdateSoundSettings) {
    const stored = await saveBoardUpdateSoundSettings(next);
    setSettings(stored);
    if (settings?.customSound && settings.customSound.id !== stored.customSound?.id) {
      await deleteBoardSound(settings.customSound.id).catch(() => undefined);
    }
  }

  /** OSのファイル選択から音楽を取り込み、保存に失敗したコピーは回収する。 */
  async function chooseSound() {
    if (!settings) return;
    const result = await DocumentPicker.getDocumentAsync({
      type: "audio/*",
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (asset.size && asset.size > MAX_BOARD_SOUND_BYTES) throw new Error("音源は50MB以下を選択してください");
    const id = await importBoardSound({ uri: asset.uri, name: asset.name, file: asset.file });
    try {
      await save({ ...settings, customSound: { id, name: asset.name } });
    } catch (reason) {
      await deleteBoardSound(id).catch(() => undefined);
      throw reason;
    }
  }

  return (
    <View style={[styles.card, isDark && styles.cardDark]}>
      <Text style={[styles.title, isDark && styles.textDark]}>板更新時の新着スレッド音</Text>
      <Text style={[styles.description, isDark && styles.secondaryDark]}>
        板を更新して新しいスレッドが増えたときに1回鳴らします。初期設定はオフです。
      </Text>
      {settings ? (
        <>
          <Text style={[styles.source, isDark && styles.textDark]} numberOfLines={2}>
            音源：{settings.customSound?.name ?? "標準音（レトロ電子音）"}
          </Text>
          <View onLayout={(event) => setControlsWidth(event.nativeEvent.layout.width)}>
            {controlsWidth > 0 ? (
              <Host
                matchContents={{ vertical: true }}
                style={{ width: controlsWidth }}
                colorScheme={isDark ? "dark" : "light"}
              >
                <Column spacing={8} style={{ width: controlsWidth }}>
                  <Switch
                    label="新着スレッド音を鳴らす"
                    value={settings.enabled}
                    disabled={busy}
                    onValueChange={(enabled) => void change(() => save({ ...settings, enabled }))}
                  />
                  <Button
                    label="音源を選ぶ"
                    variant="outlined"
                    disabled={busy}
                    onPress={() => void change(chooseSound)}
                  />
                  <Row spacing={8}>
                    <Button
                      label={playback.playing ? "停止" : "試聴"}
                      disabled={busy}
                      onPress={() => {
                        setMessage(null);
                        if (playback.playing) stopBoardUpdateSound();
                        else void playBoardUpdateSound(settings, { preview: true });
                      }}
                    />
                    <Button
                      label="標準音に戻す"
                      variant="outlined"
                      disabled={busy || !settings.customSound}
                      onPress={() => void change(() => save({ ...settings, customSound: null }))}
                    />
                  </Row>
                </Column>
              </Host>
            ) : null}
          </View>
          <Text style={[styles.description, isDark && styles.secondaryDark]}>
            MP3・M4A・WAVなど、端末で再生できる50MB以下の音源を選べます。音量は端末のメディア音量に従います。マナーモード中は通知音を鳴らしませんが、試聴はできます。
          </Text>
        </>
      ) : (
        <Text style={[styles.description, isDark && styles.secondaryDark]}>読み込み中…</Text>
      )}
      {message || playback.error ? <Text style={styles.error}>{message || playback.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 12, borderRadius: 14, backgroundColor: "#fff" },
  cardDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  title: { color: "#0f172a", fontSize: 15, fontWeight: "800" },
  source: { color: "#0f172a", fontSize: 13 },
  description: { color: "#64748b", fontSize: 12, lineHeight: 18 },
  textDark: { color: "#f1f5f9" },
  secondaryDark: { color: "#a8b3c4" },
  error: { color: "#ef4444", fontSize: 12 },
});
