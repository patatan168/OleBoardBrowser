/** スレッド内検索の入力、モード切替、板別のお気に入りを表示する。 */
import type { Ref } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import {
  FavoriteResponseSearchList,
  SearchBookmarkButton,
  SearchRegexModeToggle,
} from "@/components/common/ResponseSearchControls";
import { SearchOrModeToggle } from "@/components/common/SearchOrMode";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { INPUT_PLACEHOLDER_COLOR } from "@/constants/theme";
import type { FavoriteResponseSearch } from "@/functions/common/favoriteSearch";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";
import { useBoardFavoriteSearches } from "./useBoardFavoriteSearches";

type Props = {
  boardUrl: string;
  boardName: string;
  inputRef: Ref<React.ComponentRef<typeof TextInput>>;
  query: string;
  orMode: boolean;
  regexMode: boolean;
  regexError: string | null;
  backgroundColor?: string;
  onChangeQuery: (query: string) => void;
  onChangeOrMode: (enabled: boolean) => void;
  onChangeRegexMode: (enabled: boolean) => void;
  onSelectFavorite: (favorite: FavoriteResponseSearch) => void;
};

/** 開いている間だけ保存済み検索を読み込み、選んだ条件を閲覧画面の検索へ渡す。 */
export function ThreadSearchPanel({
  boardUrl,
  boardName,
  inputRef,
  query,
  orMode,
  regexMode,
  regexError,
  backgroundColor,
  onChangeQuery,
  onChangeOrMode,
  onChangeRegexMode,
  onSelectFavorite,
}: Props) {
  const { isDark, customColorsEnabled, palette } = useAppTheme();
  const {
    favoriteSearches,
    favoriteSearchDisabled,
    favoriteSearchSaving,
    favoriteSearchError,
    searchBookmarked,
    toggleFavoriteSearch,
  } = useBoardFavoriteSearches({
    visible: true,
    boardUrl,
    boardName,
    query,
    orMode,
    regexMode,
    invalidQuery: regexError !== null,
  });
  return (
    <View style={styles.searchPanel}>
      <View style={styles.searchRow}>
        <TextInput
          ref={inputRef}
          autoFocus={Platform.OS === "android"}
          autoCapitalize="none"
          autoCorrect={false}
          value={query}
          onChangeText={onChangeQuery}
          placeholder={regexMode ? "正規表現でレスを検索" : "レスを検索"}
          placeholderTextColor={
            customColorsEnabled ? palette.secondaryText : isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR
          }
          returnKeyType="search"
          style={[
            styles.search,
            isDark && styles.searchDark,
            backgroundColor !== undefined && { backgroundColor },
            customColorsEnabled && { color: palette.text },
          ]}
        />
        <SearchOrModeToggle enabled={orMode} disabled={regexMode} onChange={onChangeOrMode} />
        <SearchRegexModeToggle enabled={regexMode} onChange={onChangeRegexMode} />
        <SearchBookmarkButton
          active={searchBookmarked}
          disabled={favoriteSearchDisabled}
          saving={favoriteSearchSaving}
          onPress={() => void toggleFavoriteSearch()}
        />
      </View>
      <FavoriteResponseSearchList favorites={favoriteSearches} onSelect={onSelectFavorite} />
      {regexError ? <Text style={[styles.searchError, isDark && styles.searchErrorDark]}>{regexError}</Text> : null}
      {favoriteSearchError ? (
        <Text style={[styles.searchError, isDark && styles.searchErrorDark]}>{favoriteSearchError}</Text>
      ) : null}
    </View>
  );
}
