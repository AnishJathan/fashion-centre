import * as WebBrowser from "expo-web-browser";
import { apiFetch, apiUrl } from "./api";
import { appReturn, beginSignIn, finishNativeSignIn, type Provider } from "./providerSignIn";

export async function browserSignIn(provider: Provider, shop?: string): Promise<boolean> {
  const start = await beginSignIn(apiFetch, new URL(apiUrl("/")).origin, "native", provider, shop);
  const result = await WebBrowser.openAuthSessionAsync(start.url, appReturn);
  if (result.type !== "success") return false;
  await finishNativeSignIn(apiFetch, provider, result.url, start.verifier!);
  return true;
}
