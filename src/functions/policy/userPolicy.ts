import AsyncStorage from "@react-native-async-storage/async-storage";

export const USER_POLICY_VERSION = 1;

const USER_POLICY_ACCEPTANCE_KEY = "user-policy-acceptance-v1";

/** 現行版の利用ルールへ同意済みかを端末保存値から判定する。 */
export async function hasAcceptedUserPolicy(): Promise<boolean> {
  return (await AsyncStorage.getItem(USER_POLICY_ACCEPTANCE_KEY)) === String(USER_POLICY_VERSION);
}

/** 現行版の利用ルールへの同意を端末へ保存する。 */
export async function acceptUserPolicy(): Promise<void> {
  await AsyncStorage.setItem(USER_POLICY_ACCEPTANCE_KEY, String(USER_POLICY_VERSION));
}
