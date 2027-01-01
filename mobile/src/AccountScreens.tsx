import { TryOnStudio } from "./TryOnStudio";
import { CountryPicker } from "./CountryPicker";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { defaultCountry, type PhoneCountry } from "./phoneCountries";
import { browserSignIn } from "./core/browserSignIn";
import { appleSignInAvailable } from "./core/providerSignIn";
import { displayFont, metrics } from "./design";
import { phoneCoverAspect } from "./editorial";
import { PhotoEditor } from "./photo/PhotoEditor";
import { otpFieldMetrics } from "./photo/layout";
import { useIsFocused } from "@react-navigation/native";
import React, { useEffect, useRef, useState } from "react";
import { Text } from "./Typography";
import {
  Alert,
  AppState,
  Modal,
  Image,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  ActivityIndicator,

} from "react-native";
import * as FS from "expo-file-system/legacy";
import { apiFetch, apiUrl } from "./core/api";
import type { Route } from "./navigation";
import { tryOnSession, verifyProfileAccount, type AccountTicket } from "./profileSession";
import { useApp } from "./state";
import {
  Screen,
  Title,
  Body,
  Button,
  Card,
  Field,
  Badge,
  Choices,
  Icon,
  usePalette,
} from "./ui";
import {
  AccountNotice,
  AccountSection,
  ConsentRow,
  PhotoPreview,
  SelectedGarment,
} from "./AccountUI";
import { isPickingLibraryPhoto, appendPhoto, inspectFile } from "./photo/native";
import {
  normalisePhone,
  safeGarmentUrl,
  MAX_PHOTO_BYTES,
  resolutionWarning,
} from "./photo/validation";
import { useAuthenticatedTryOnResult } from "./photo/useAuthenticatedTryOnResult";
type Props = {
  route: Route;
  navigate: (route: Route) => void;
  back: () => void;
  onPhotoSaved?: () => void | Promise<void>;
};
import {
  hasPendingSubmission,
  reserveSubmission,
  releaseSubmission,
  pollJobOnce,
  tryOnFailure,
  validJobId,
} from "./photo/jobs";
import {
  readTryOnJobsForAccount,
  removeTryOnJob,
  saveTryOnRunning,
  saveTryOnSubmitting,
  TryOnJobStorageRecoveryError,
} from "./photo/tryOnJobStore";
import Svg, { Path } from "react-native-svg";
const configuredUrl = (path: string) => {
  try {
    return apiUrl(path);
  } catch {
    return "";
  }
};
import { phoneCountries } from "./phoneCountries";
function InlineCountryPicker({ country, onChange, disabled }: { country: PhoneCountry; onChange: (c: PhoneCountry) => void; disabled?: boolean }) {
  const p = usePalette();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ zIndex: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Country code ${country.dial}`}
        accessibilityState={{ expanded: open, disabled: !!disabled }}
        disabled={disabled}
        onPress={() => setOpen(v => !v)}
        style={{ minHeight: metrics.touch, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRightWidth: 1, borderRightColor: p.line, opacity: disabled ? 0.6 : 1 }}
      >
        <Text style={{ color: p.text, fontSize: 15, fontWeight: "600" }}>{country.dial}</Text>
        <Text style={{ color: p.muted, fontSize: 11 }}>{open ? "▲" : "▼"}</Text>
      </Pressable>
      {open && (
        <View style={{ position: "absolute", top: "100%", left: 0, width: 240, marginTop: 6, zIndex: 20, elevation: 8, borderRadius: metrics.controlRadius, borderWidth: 1, borderColor: p.line, backgroundColor: p.surface, overflow: "hidden" }}>
          <ScrollView nestedScrollEnabled style={{ maxHeight: 240 }}>
            {phoneCountries.map(item => {
              const selected = item.dial === country.dial && item.name === country.name;
              return (
                <Pressable
                  key={`${item.name}-${item.dial}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name} ${item.dial}`}
                  accessibilityState={{ selected }}
                  onPress={() => { onChange(item); setOpen(false); }}
                  style={{ minHeight: 44, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: selected ? p.tint : "transparent" }}
                >
                  <Text style={{ color: p.text, fontSize: 14 }}>{item.name}</Text>
                  <Text style={{ color: p.muted, fontSize: 14 }}>{item.dial}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Please try again.";
  function Login({mode = "login", simulation, browse, openMerchant, onPhotoSaved, studio = false }: {mode?: "login" | "signup"; studio?: boolean; simulation: boolean; browse: () => void; openMerchant: () => void; onPhotoSaved?: () => void | Promise<void> }) {  const p = usePalette();
  const app = useApp();
  const { width, fontScale } = useWindowDimensions();
  const [codeFieldWidth, setCodeFieldWidth] = useState(0);
  const codeMetrics = otpFieldMetrics(codeFieldWidth || width - 72, fontScale);
  const [step, setStep] = useState<"phone" | "code" | "account">("phone"),

    [country, setCountry] = useState<PhoneCountry>(defaultCountry),
    [phone, setPhone] = useState(""),
    [sentTo, setSentTo] = useState(""),
    [code, setCode] = useState(""),
    [message, setMessage] = useState(""),
    [messageError, setMessageError] = useState(false),
    [busy, setBusy] = useState(false),
    [openingProvider, setOpeningProvider] = useState<"google" | "apple" | null>(null),
    [appleAvailable, setAppleAvailable] = useState(false),
    [expires, setExpires] = useState(0),
    [resend, setResend] = useState(0),
    [now, setNow] = useState(Date.now()),
    [attempts, setAttempts] = useState(0);
    const issue = phoneIssue(country, phone);
    const [editingPhoto, setEditingPhoto] = useState(false);
    const [photoVersion, setPhotoVersion] = useState(0);
    const phoneValid = issue === null && phone.replace(/\D/g, "").length > 0,
    [photoError, setPhotoError] = useState(false);
  const [hasPhoto, setHasPhoto] = useState<boolean | undefined>(undefined);
  const active = useRef(true),
    inflight = useRef(false),
    abort = useRef<AbortController | null>(null);
  useEffect(() => {
    active.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const providerCheck = new AbortController();
    if (!simulation) {
      abort.current = new AbortController();
      void appleSignInAvailable(apiFetch, providerCheck.signal).then(available => {
        if (!providerCheck.signal.aborted) setAppleAvailable(available);
      });
      void Promise.resolve()
        .then(() => apiFetch("/api/auth/me", { signal: abort.current?.signal }))
        .then(async (r) => {
          if (active.current && !inflight.current && r.status === 401) {
            tryOnSession.clear();
            app.clearStylePreferences();
          }
          if (r.ok) {
            const account = await r.json();
            if (active.current && !inflight.current) {
              setHasPhoto(account?.hasPhoto);
              setStep("account");

              if (account?.hasPhoto && !studio) {
                await onPhotoSaved?.();
              }
            }
          }
        })
        .catch(() => {});
    }
    return () => {
      active.current = false;
      clearInterval(timer);
      providerCheck.abort();
      abort.current?.abort();
    };
  }, [simulation]);


  function phoneIssue(country: PhoneCountry, raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  // Same rule as normalisePhone: +1 keeps the digits, other codes drop a leading trunk 0
  const national = country.dial === "+1" ? digits : digits.replace(/^0/, "");
  if (national.length !== country.digits) {
    return `${country.name} numbers have ${country.digits} digits. You entered ${national.length}.`;
  }
  return null;
}
  async function action(verify: boolean) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setMessage("");
    setMessageError(false);
    try {
      const sampleDigits = phone.replace(/[\s()-]/g, "");
      if (simulation && !verify && !/^\d{7,12}$/.test(sampleDigits))
        throw new Error(
          "Enter 7–12 digits without the country code. A sample number is fine.",
        );
      const number = verify
        ? sentTo
        : simulation
          ? country.dial + sampleDigits
          : normalisePhone(country.dial, phone);
      if (verify && (Date.now() >= expires || (attempts >= 3 && simulation)))
        throw new Error(
          "Code expired or too many attempts. Request a new code.",
        );
      if (verify && !/^\d{6}$/.test(code))
        throw new Error("Enter the six-digit code.");
      if (!verify && Date.now() < resend)
        throw new Error("Please wait before requesting another code.");
      let data: {
        expiresInSeconds?: number;
        resendInSeconds?: number;
        hasPhoto?: boolean;
      } = {};
      if (simulation) {
        if (verify && code !== "123456") {
          setAttempts((n) => n + 1);
          throw new Error("Incorrect demo code. Use 123456.");
        }
      } else {
        abort.current = new AbortController();
        const r = await apiFetch(
          "/api/auth/" + (verify ? "verify-code" : "request-code"),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              verify ? { phone: number, code } : { phone: number },
            ),
            signal: abort.current?.signal,
          },
        );
        if (!r.ok)
          throw new Error(
            r.status === 410
              ? "Code expired. Request a new one."
              : r.status === 429
                ? verify
                  ? "Too many attempts. Request a new code."
                  : "Too many requests. Wait before trying again."
                : r.status === 503
                  ? "WhatsApp sign-in is temporarily unavailable. Please try again later."
                  : verify
                    ? "Code not accepted."
                    : "Could not send the code. Check your number and connection.",
          );
        data = await r.json();
        if (verify) {
          tryOnSession.clear();
          app.clearStylePreferences();
        }
      }
      if (!active.current) return;
      if (verify) {
        setHasPhoto(data.hasPhoto);
        setCode("");
        if (simulation) setStep("account");
        else browse();
        if (data.hasPhoto) {
          await onPhotoSaved?.();
        } else {
          setStep("account");
        }
      }
      else {
        const t = Date.now();
        setNow(t);
        setExpires(t + (data.expiresInSeconds ?? 120) * 1000);
        setResend(t + (data.resendInSeconds ?? 30) * 1000);
        setSentTo(number);
        setCode("");
        setAttempts(0);
        setStep("code");
      }
    } catch (e) {
      if (active.current) {
        setMessageError(true);
        setMessage(errorText(e));
      }
    } finally {
      inflight.current = false;
      if (active.current) setBusy(false);
    }
  }
  async function signInWith(provider: "google" | "apple") {
    if (inflight.current) return;
    inflight.current = true;
    abort.current?.abort();
    setBusy(true);
    setOpeningProvider(provider);
    setMessage("");
    setMessageError(false);
    try {
      await browserSignIn(provider);
      if (!active.current) return;
      app.clearStylePreferences();
      tryOnSession.clear();
      const verified = await verifyProfileAccount(() => apiFetch("/api/auth/me"), () => active.current);
      if (!verified) throw new Error("Sign-in didn’t finish. Try again.");
      setPhotoError(false);
      setHasPhoto(verified.account.hasPhoto);
      setPhotoVersion(value => value + 1);

      if (verified.account.hasPhoto) {
        await onPhotoSaved?.();
      } else {
        setStep("account");
      }
    } catch (cause) {
      if (active.current) { setMessage(errorText(cause)); setMessageError(true); }
    } finally {
      inflight.current = false;
      if (active.current) { setBusy(false); setOpeningProvider(null); }
    }
  }
  async function logout() {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    setMessage("");
    setMessageError(false);
    try {
      const r = await apiFetch("/api/auth/logout", { method: "POST" });
      if (!r.ok) throw new Error("Could not sign out.");
      app.clearStylePreferences();
      tryOnSession.clear();
      if (active.current) {
        setStep("phone");
        setCode("");
        setMessage("Signed out.");
      }
    } catch (e) {
      if (active.current) {
        setMessageError(true);
        setMessage(errorText(e));
      }
    } finally {
      inflight.current = false;
      if (active.current) setBusy(false);
    }
  }
  function SignInDivider({ label }: { label: string }) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: p.line }} />
      <Text style={{ color: p.muted, fontSize: 11, lineHeight: 16, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6 }}>{label}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: p.line }} />
    </View>
  );
}
  const remaining = Math.max(0, Math.ceil((expires - now) / 1000)),
    cooldown = Math.max(0, Math.ceil((resend - now) / 1000));
    const signedIn = step === "account";
    if (step === "account")
  return (
    <SignedInAccount
      demo={simulation}
      studio={studio}
      busy={busy}
      hasPhoto={hasPhoto}
      photoVersion={photoVersion}
      photoError={photoError}
      editing={editingPhoto}
      onEdit={() => setEditingPhoto(true)}
      onCancelEdit={() => setEditingPhoto(false)}
      onPhotoError={() => setPhotoError(true)}
      onPhotoLoad={() => setPhotoError(false)}
      onRetryPhoto={() => {
        setPhotoError(false);
        setPhotoVersion((v) => v + 1);
      }}
      onSaved={() => {
        setEditingPhoto(false);
        setHasPhoto(true);
        setPhotoError(false);
        setPhotoVersion((v) => v + 1);
      }}
      onBrowse={browse}
      onLogout={() => void logout()}
      onRestartDemo={() => {
        setStep("phone");
        setCode("");
        setResend(0);
        setMessage("");
        setMessageError(false);
      }}
    />
  );
return (
  <View style={{ flex: 1, backgroundColor: p.background }}>
    <View style={{ height: "42%" }}>
      <Image
        source={require("../assets/editorial/field-wide.jpg")}
        accessible={false}
        resizeMode="cover"
        style={{ width: "100%", height: "100%" }}
      />
    </View>

    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, marginTop: -28, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: p.surface }}
      contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 28, paddingBottom: 36, gap: 18 }}
    >
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={{ color: p.text, fontFamily: displayFont, fontSize: 28, lineHeight: 34 }}>
          {mode === "signup" ? "Create account" : "Welcome back"}
        </Text>
<Text style={{ color: p.muted, fontSize: 14, lineHeight: 20 }}>
  {simulation
    ? "Try the sign-in with a sample number."
    : step === "code"
      ? "Enter the code we sent on WhatsApp."
      : "Continue with a single tap or WhatsApp."}
</Text>
      </View>

      {!!message && <AccountNotice message={message} error={messageError} />}
{step === "phone" && (
  <View style={{ gap: 12 }}>
    <View style={{ zIndex: 10, elevation: 10 }}>
<View style={{ flexDirection: fontScale >= 1.4 || width < 340 ? "column" : "row", alignItems: "stretch", borderRadius: metrics.controlRadius, borderWidth: 0.5, borderColor: issue ? p.error : p.line, backgroundColor: p.surface }}>
        <InlineCountryPicker country={country} onChange={setCountry} disabled={busy} />
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
          <Field
            compact
            style={{ minHeight: metrics.touch, fontSize: 16, borderWidth: 0 }}
            label="WhatsApp number"
            placeholder="Mobile number"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            inputMode="tel"
            autoComplete={simulation ? "off" : "tel-national"}
            textContentType={simulation ? "none" : "telephoneNumber"}
            importantForAutofill={simulation ? "no" : "yes"}
            autoCorrect={false}
            editable={!busy}
            maxLength={22}
            returnKeyType="done"
            onSubmitEditing={() => { if (!busy && phone.trim()) void action(false); }}
          />
        </View>
      </View>
    </View>
{!!issue && (
  <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 }}>
    <Icon name="info" size={14} color={p.error} />
    <Text style={{ flex: 1, color: p.error, fontSize: 12, lineHeight: 17 }}>{issue}</Text>
  </View>
)}
    <Button
  label={busy && !openingProvider ? "Sending code…" : simulation ? "Start demo" : "Send WhatsApp code"}
  disabled={busy || !phoneValid}
  busy={busy && !openingProvider}
  onPress={() => void action(false)}
/>

    <View style={{ marginTop: 1, marginBottom: 8, alignItems: "center" }}>
      <SignInDivider label="or continue with" />
    </View>

{!simulation && (
  <View style={{ flexDirection: "row", justifyContent: "center", gap: 16 }}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      disabled={busy}
      onPress={() => void signInWith("google")}
      style={({ pressed }) => ({
        width: 50, height: 50, borderRadius: 25,
        borderWidth: 1, borderColor: p.line, backgroundColor: p.surface,
        alignItems: "center", justifyContent: "center",
        opacity: pressed || busy ? 0.6 : 1,
      })}
    >
      {openingProvider === "google" ? (
        <ActivityIndicator color={p.accent} />
      ) : (
        <Svg width={18} height={18} viewBox="0 0 48 48">
          <Path fill={p.text} d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.8 6C12.3 13.6 17.7 9.5 24 9.5z" />
          <Path fill={p.text} d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4 7.1-10 7.1-17.5z" />
          <Path fill={p.text} d="M10.4 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.8-6z" />
          <Path fill={p.text} d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.7-4.2-13.6-10l-7.8 6C6.5 42.6 14.6 48 24 48z" />
        </Svg>
      )}
    </Pressable>

    {appleAvailable && (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue with Apple"
        disabled={busy}
        onPress={() => void signInWith("apple")}
        style={({ pressed }) => ({
          width: 50, height: 50, borderRadius: 25,
          backgroundColor: "#000", alignItems: "center", justifyContent: "center",
          opacity: pressed || busy ? 0.6 : 1,
        })}
      >
        {openingProvider === "apple" ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Svg width={20} height={20} viewBox="0 0 384 512">
            <Path fill="#FFFFFF" d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
          </Svg>
        )}
      </Pressable>
    )}
  </View>
)}
    {!simulation && (
      <Pressable accessibilityRole="link" disabled={busy} onPress={openMerchant} style={{ alignSelf: "center", marginTop: 10, marginBottom: 5, justifyContent: "center" }}>
        <Text style={{ color: p.muted, fontSize: 14, textDecorationLine: "underline" }}>I’m a store owner</Text>
      </Pressable>
    )}
{!simulation && (
  <Button
    label={studio ? "Back to Try On" : signedIn ? "Start browsing" : "Browse as guest"}
    secondary
    onPress={browse}
  />
)}
  </View>
)}
{step === "code" && (
  <Card>
    <AccountSection
      step="Step 2 of 2"
      title="Enter your code"
      description={`Code for ${sentTo.slice(0, 3)} •••• ${sentTo.slice(-3)}`}
    />

    <Field
      label="Six-digit code"
      placeholder="000000"
      value={code}
      onChangeText={(v) => setCode(v.replace(/\D/g, ""))}
      keyboardType="number-pad"
      inputMode="numeric"
      autoComplete={simulation ? "off" : "one-time-code"}
      textContentType={simulation ? "none" : "oneTimeCode"}
      importantForAutofill={simulation ? "no" : "yes"}
      autoCorrect={false}
      editable={!busy}
      maxLength={6}
      returnKeyType="done"
      onSubmitEditing={() => {
        if (!busy && remaining && code.length === 6) void action(true);
      }}
      onLayout={(event) =>
        setCodeFieldWidth(event.nativeEvent.layout.width)
      }
      style={{
        ...codeMetrics,
        fontVariant: ["tabular-nums"],
        textAlign: "center",
      }}
    />

    <Text
      style={{
        color: remaining ? p.muted : p.error,
        fontSize: 13,
        textAlign: "center",
      }}
    >
      {remaining
        ? `Code expires in ${Math.floor(remaining / 60)}:${String(
            remaining % 60,
          ).padStart(2, "0")}`
        : "Code expired. Request a new one below."}
    </Text>

    <Button
      busy={busy}
      label={busy ? "Please wait…" : "Verify code"}
      disabled={busy || remaining === 0 || code.length !== 6}
      onPress={() => void action(true)}
    />

    <Button
      label={cooldown ? `Resend code in ${cooldown}s` : "Resend code"}
      disabled={busy || cooldown > 0}
      secondary
      onPress={() => void action(false)}
    />

    <Button
      label="Use a different number"
      disabled={busy}
      secondary
      onPress={() => {
        setStep("phone");
        setCode("");
        setMessage("");
        setMessageError(false);
      }}
    />
  </Card>
)}

</ScrollView>
  </View>
);
}

function SavedTryOn({ route, navigate }: Props) {
  const { products } = useApp();
  const p = usePalette();
  const product = products.find((p) => p.id === route.productId && (!route.brandId || p.brandId === route.brandId));
  let garmentUri = "";
  if (product) {
    try {
      garmentUri = safeGarmentUrl(product.image, product.image.startsWith("/") ? new URL(apiUrl("/")).origin : "");
    } catch {}
  }
  const [ready, setReady] = useState(false),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("Checking your account and saved photo…"),
    [statusError, setStatusError] = useState(false),
    [checking, setChecking] = useState(true),
    [previewVersion, setPreviewVersion] = useState(0),
    [previewError, setPreviewError] = useState(false),
    [result, setResult] = useState("");
  const [confirming, setConfirming] = useState(false);
  const reviewedTicket = useRef<AccountTicket | null>(null);
  const [prerequisite, setPrerequisite] = useState<"sign-in" | "photo" | null>(null);
  const [checkVersion, setCheckVersion] = useState(0);
  const accountTicket = useRef<AccountTicket | null>(null);
  const lastVerifiedTicket = useRef<AccountTicket | null>(null);
  const resultTicket = useRef<AccountTicket | null>(null);
  const currentResult =
    result &&
    accountTicket.current &&
    resultTicket.current?.accountId === accountTicket.current.accountId &&
    resultTicket.current?.revision === accountTicket.current.revision &&
    tryOnSession.current(accountTicket.current)
      ? result
      : "";
  const resultImage = useAuthenticatedTryOnResult(
    currentResult || null,
    accountTicket.current,
    previewVersion,
  );
  const [editing, setEditing] = useState(false);

  function clearResult() {
    resultTicket.current = null;
    setResult("");
  }

  function displayResult(jobId: string, ticket: AccountTicket) {
    resultTicket.current = ticket;
    setResult(jobId);
  }
  const activeTicket = accountTicket.current;
  const activeAccountId =
    activeTicket && tryOnSession.current(activeTicket)
      ? activeTicket.accountId
      : null;
  const accountSubmissionPending =
    !!activeAccountId &&
    !!product &&
    hasPendingSubmission(activeAccountId, product.id);

  function onPhotoSaved() {
    setEditing(false);
    clearResult();
    setPreviewError(false);
    setPreviewVersion(v => v + 1);
    setCheckVersion(v => v + 1); // check the account and photo again
  }
  const alive = useRef(true),
    submitted = useRef<string | null>(null),
    abort = useRef(new AbortController()),
    download = useRef<ReturnType<typeof FS.createDownloadResumable> | null>(
      null,
    ),
    temporary = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    alive.current = true;
    const checkAbort = new AbortController();
    abort.current = checkAbort;
    accountTicket.current = null;
    setReady(false);
    setConsent(false);
    setChecking(true);
    setPrerequisite(null);
    setStatusError(false);
    setMessage("Checking your account and saved photo…");
    void Promise.resolve()
      .then(() => verifyProfileAccount(
        () => apiFetch("/api/auth/me", { signal: checkAbort.signal, cache: "no-store" }),
        () => active && alive.current && !checkAbort.signal.aborted,
      ))
      .then(async (verified) => {
        if (!active || !alive.current || checkAbort.signal.aborted) return;
        if (!verified) {
          lastVerifiedTicket.current = null;
          clearResult();
          setPreviewError(false);
          setPreviewVersion((value) => value + 1);
          setConfirming(false);
          setPrerequisite("sign-in");
          setMessage("");
          return;
        }
        const previousTicket = lastVerifiedTicket.current;
        if (
          previousTicket &&
          (previousTicket.accountId !== verified.ticket.accountId ||
            previousTicket.revision !== verified.ticket.revision)
        ) {
          clearResult();
          setPreviewError(false);
          setPreviewVersion((value) => value + 1);
          setBusy(false);
          setConfirming(false);
        }
        lastVerifiedTicket.current = verified.ticket;
        accountTicket.current = verified.ticket;
        const ticket = verified.ticket;
        const isCurrent = () =>
          active &&
          alive.current &&
          !checkAbort.signal.aborted &&
          accountTicket.current === ticket &&
          tryOnSession.current(ticket);
        let hasRecoveryNotice = false;
        const savedJobs = await readTryOnJobsForAccount(ticket.accountId);
        if (!isCurrent()) return;
        for (const record of savedJobs) {
          if (record.accountId !== ticket.accountId) continue;
          if (!hasPendingSubmission(ticket.accountId, record.productId))
            reserveSubmission(ticket.accountId, record.productId);

          if (record.state === "submitting") {
            if (record.productId === product?.id) {
              hasRecoveryNotice = true;
              setStatusError(true);
              setMessage(
                "A try-on submission may have started before this app was interrupted. Its outcome is uncertain; it will not be submitted again automatically.",
              );
            }
            continue;
          }

          const selectedProduct = record.productId === product?.id;
          if (selectedProduct) {
            hasRecoveryNotice = true;
            setStatusError(false);
            setBusy(true);
            setMessage("Resuming your previously submitted try-on…");
          }
          void (async () => {
            try {
              const outcome = await pollJobOnce(ticket.accountId, record.productId, {
                id: record.jobId,
                active: isCurrent,
                read: (path) =>
                  apiFetch(path, { signal: checkAbort.signal }),
              });
              if (!isCurrent() || outcome === "stopped") return;
              if (outcome === "timeout") {
                if (selectedProduct) {
                  setStatusError(true);
                  setMessage(
                    "This saved try-on is still running or could not be confirmed. It remains blocked; no new request was sent.",
                  );
                }
                return;
              }

              if (outcome === "failed") {
                try {
                  await removeTryOnJob(ticket.accountId, record.productId);
                } catch (e) {
                  throw new Error(
                    "The saved try-on failed, but its recovery record could not be cleared (" +
                      errorText(e) +
                      "). This garment remains blocked; no new generation was sent.",
                  );
                }
                releaseSubmission(ticket.accountId, record.productId);
                if (selectedProduct) {
                  setStatusError(true);
                  setMessage("The saved try-on did not complete.");
                }
                return;
              }

              const currentAccount = await verifyProfileAccount(
                () =>
                  apiFetch("/api/auth/me", {
                    signal: checkAbort.signal,
                    cache: "no-store",
                  }),
                isCurrent,
              );
              if (
                !currentAccount ||
                !isCurrent() ||
                currentAccount.account.id !== ticket.accountId
              )
                return;

              const recoveredProduct = products.find(
                (item) => item.id === record.productId,
              );
              if (recoveredProduct) {
                tryOnSession.recordSucceeded(ticket, {
                  jobId: record.jobId,
                  productId: record.productId,
                  productName: recoveredProduct.name,
                  brandName: recoveredProduct.brandName,
                  completedAt: Date.now(),
                });
              }
              if (selectedProduct) {
                displayResult(record.jobId, ticket);
                setStatusError(false);
                setMessage(
                  "Generated illustration, not a guarantee of size or physical fit.",
                );
              }
              try {
                await removeTryOnJob(ticket.accountId, record.productId);
              } catch (e) {
                throw new Error(
                  "The saved try-on completed, but its recovery record could not be cleared (" +
                    errorText(e) +
                    "). This garment remains blocked; no new generation was sent.",
                );
              }
              releaseSubmission(ticket.accountId, record.productId);
            } catch (e) {
              if (isCurrent()) {
                setStatusError(true);
                setMessage(
                  errorText(e) +
                    (selectedProduct
                      ? " The saved job remains blocked; no new generation was sent."
                      : " Another saved try-on remains blocked; no new generation was sent."),
                );
              }
            } finally {
              if (isCurrent() && selectedProduct) setBusy(false);
            }
          })();
        }
        const photo = await apiFetch("/api/users/me/photo", {
          method: "HEAD",
          signal: checkAbort.signal,
        });
        if (!active || !alive.current || checkAbort.signal.aborted) return;
        if (!tryOnSession.current(verified.ticket))
          throw new Error("Your account changed. Check your account again to continue.");
        if (photo.status === 401) {
          tryOnSession.clear();
          setPrerequisite("sign-in");
          setMessage("");
          return;
        }
        if (photo.status === 404) {
          setPrerequisite("photo");
          setMessage("");
          return;
        }
        if (!photo.ok) throw new Error("We couldn’t check your saved photo. Please try again.");
        setReady(true);
        if (!hasRecoveryNotice) setMessage("");
      })
      .catch((e) => {
        if (active && alive.current) {
          setStatusError(true);
          setMessage(errorText(e));
        }
      })
      .finally(() => {
        if (active && alive.current) setChecking(false);
      });
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active" && !isPickingLibraryPhoto()) {
        active = false;
        abort.current.abort();
        void download.current?.cancelAsync().catch(() => {});
        if (alive.current) {
          accountTicket.current = null;
          setReady(false);
          setConsent(false);
          clearResult();
          setChecking(false);
          setPrerequisite(null);
          setStatusError(false);
          setBusy(false);
          setMessage(
            "Your photo is hidden while try-on is paused. Retry the account check to continue. An already submitted job may still run; this check will not submit another generation.",
          );
        }
        alive.current = false;
      }
    });
    return () => {
      active = false;
      alive.current = false;
      abort.current.abort();
      void download.current?.cancelAsync().catch(() => {});
      if (temporary.current)
        void FS.deleteAsync(temporary.current, { idempotent: true }).catch(
          () => {},
        );
      sub.remove();
    };
  }, [checkVersion]);
  async function run() {
    const ticket = accountTicket.current;
    if (
      !product ||
      !ready ||
      !consent ||
      !alive.current ||
      !ticket ||
      !tryOnSession.current(ticket) ||
      submitted.current === ticket.accountId
    )
      return;
    if (!reserveSubmission(ticket.accountId, product.id)) return;
    let postBegan = false;
    let submittingMarkerSaved = false;
    let markerCleanupFailed = false;
    let terminal = false;
    let runningPersistenceFailed = false;
    submitted.current = ticket.accountId;
    abort.current = new AbortController();
    clearResult();
    setStatusError(false);
    setPreviewError(false);
    setBusy(true);
    setMessage("Preparing garment…");
    const totalTimeout = setTimeout(() => {
      abort.current.abort();
      void download.current?.cancelAsync().catch(() => {});
    }, 120000);
    try {
      const verified = await verifyProfileAccount(
        () => apiFetch("/api/auth/me", { signal: abort.current.signal, cache: "no-store" }),
        () => alive.current && !abort.current.signal.aborted,
      );
      if (!verified || !accountTicket.current || !tryOnSession.current(accountTicket.current) ||
          verified.account.id !== accountTicket.current.accountId)
        throw new Error("Your account changed. Reopen try-on and review your saved photo.");
      const uri = safeGarmentUrl(product.image, new URL(apiUrl("/")).origin);
      if (!FS.cacheDirectory)
        throw new Error("Temporary file storage is unavailable.");
      const target = FS.cacheDirectory + "garment-" + Date.now() + ".image";
      temporary.current = target;
      let exceeded = false;
      download.current = FS.createDownloadResumable(
        uri,
        target,
        { sessionType: FS.FileSystemSessionType.FOREGROUND },
        (progress: {
          totalBytesWritten: number;
          totalBytesExpectedToWrite: number;
        }) => {
          if (
            progress.totalBytesWritten > MAX_PHOTO_BYTES ||
            progress.totalBytesExpectedToWrite > MAX_PHOTO_BYTES
          ) {
            exceeded = true;
            void download.current?.cancelAsync().catch(() => {});
          }
        },
      );
      const file = await download.current.downloadAsync().catch(() => undefined);
      if (exceeded) throw new Error("This garment image exceeds 10 MiB.");
      if (!file || file.status !== 200)
        throw new Error("Couldn’t load the garment image. Check your connection and try again.");
      const rawHeader = Object.entries(file.headers).find(
        ([k]) => k.toLowerCase() === "content-type",
      )?.[1];
      const header =
        typeof rawHeader === "string"
          ? rawHeader.split(";")[0].trim().toLowerCase()
          : undefined;
      const { type: garmentType } = await inspectFile(target, header);
      if (!alive.current) return;
      if (abort.current.signal.aborted)
        throw new Error("The garment took too long to load. Try again.");
      if (!tryOnSession.current(ticket))
        throw new Error("Your account changed. Reopen try-on before sending images.");
      const form = new FormData();
      appendPhoto(form, "garment", {
        uri: target,
        name:
          "garment." +
          (garmentType === "image/png"
            ? "png"
            : garmentType === "image/webp"
              ? "webp"
              : "jpg"),
        type: garmentType,
      });
      setMessage("Submitting one try-on request…");
      try {
        await saveTryOnSubmitting(ticket.accountId, product.id);
        submittingMarkerSaved = true;
      } catch (error) {
        if (error instanceof TryOnJobStorageRecoveryError) throw error;
        throw new Error(
          "Could not save the pending request on this device. No try-on request was sent, so it is safe to retry.",
        );
      }
      if (
        !alive.current ||
        abort.current.signal.aborted ||
        accountTicket.current !== ticket ||
        !tryOnSession.current(ticket)
      )
        throw new Error(
          "Your account changed. Reopen try-on before sending images.",
        );
      postBegan = true;
      const start = await apiFetch("/api/try-on/me", {
        method: "POST",
        body: form,
        signal: abort.current?.signal,
      });
      const failure = start.ok
        ? { message: null, duplicate: false }
        : await tryOnFailure(start);
      if (
        ((start.status >= 400 && start.status < 500 && start.status !== 408) ||
          start.status === 503) &&
        !(start.status === 409 && failure.duplicate)
      )
        postBegan = false;
      if (start.status === 401) tryOnSession.clear();
      if (!start.ok) {
        throw new Error(
          failure.message ??
            (start.status === 401
              ? "Session expired. Sign in again."
              : start.status === 409
                ? "Save your full-body photo first."
                : start.status === 503
                  ? "Try-on generation is unavailable. Your saved photo is ready for a later attempt."
                  : `Try-on was not accepted (HTTP ${start.status}).`),
        );
      }
      const job = (await start.json()) as {
        id?: string;
      };
      if (!validJobId(job.id))
        throw new Error(
          "Invalid job response. Do not submit again until the outcome is confirmed.",
        );
      try {
        await saveTryOnRunning(ticket.accountId, product.id, job.id);
      } catch {
        runningPersistenceFailed = true;
        if (
          alive.current &&
          !abort.current.signal.aborted &&
          accountTicket.current === ticket &&
          tryOnSession.current(ticket)
        ) {
          setStatusError(true);
          setMessage(
            "The try-on was submitted, but restart recovery could not be saved. Keep this screen open while we check its result.",
          );
        }
      }
      if (
        !alive.current ||
        abort.current.signal.aborted ||
        accountTicket.current !== ticket ||
        !tryOnSession.current(ticket)
      )
        return;
      if (!runningPersistenceFailed)
        setMessage(
          "Your look is being generated. Keep this screen open to follow its progress.",
        );
      const timeout = setTimeout(() => abort.current.abort(), 90000);
      try {
        const outcome = await pollJobOnce(
          ticket.accountId,
          product.id,
          {
            id: job.id,
            active: () =>
              alive.current &&
              !abort.current.signal.aborted &&
              accountTicket.current === ticket &&
              tryOnSession.current(ticket),
            read: (path) =>
              apiFetch(path, { signal: abort.current?.signal }),
          },
        );
        if (outcome === "stopped") return;
        if (outcome === "succeeded") {
          const currentAccount = await verifyProfileAccount(
            () => apiFetch("/api/auth/me", { signal: abort.current.signal, cache: "no-store" }),
            () => alive.current && !abort.current.signal.aborted,
          );
          if (!currentAccount || !tryOnSession.current(ticket) || currentAccount.account.id !== ticket.accountId)
            throw new Error("Your account changed. The completed result is hidden.");
          tryOnSession.recordSucceeded(ticket, {
            jobId: job.id,
            productId: product.id,
            productName: product.name,
            brandName: product.brandName,
            completedAt: Date.now(),
          });
          displayResult(job.id, ticket);
          setStatusError(runningPersistenceFailed);
          setMessage(
            runningPersistenceFailed
              ? "Generated illustration, not a guarantee of size or physical fit. Restart recovery could not be saved for this job."
              : "Generated illustration, not a guarantee of size or physical fit.",
          );
          try {
            await removeTryOnJob(ticket.accountId, product.id);
          } catch (e) {
            throw new Error(
              "The try-on completed, but its recovery record could not be cleared (" +
                errorText(e) +
                "). This garment remains blocked; no new generation was sent.",
            );
          }
          releaseSubmission(ticket.accountId, product.id);
          terminal = true;
          return;
        }
        if (outcome === "failed") {
          try {
            await removeTryOnJob(ticket.accountId, product.id);
          } catch (e) {
            throw new Error(
              "The try-on failed, but its recovery record could not be cleared (" +
                errorText(e) +
                "). This garment remains blocked; no new generation was sent.",
            );
          }
          releaseSubmission(ticket.accountId, product.id);
          terminal = true;
          throw new Error("Try-on did not complete.");
        }
        throw new Error(
          "Polling timed out. The job may still run; no automatic resubmission was made.",
        );
      } finally {
        clearTimeout(timeout);
      }
    } catch (e) {
      if (alive.current) {
        setStatusError(true);
        setMessage(
          runningPersistenceFailed
            ? errorText(e) +
                " Restart recovery could not be saved; no automatic retry was made."
            : errorText(e) + " No automatic retry was made.",
        );
      }
    } finally {
      clearTimeout(totalTimeout);
      if (submittingMarkerSaved && !postBegan) {
        try {
          await removeTryOnJob(ticket.accountId, product.id);
          submittingMarkerSaved = false;
        } catch (e) {
          markerCleanupFailed = true;
          if (alive.current) {
            setStatusError(true);
            setMessage(
              "The try-on request was not sent or was definitely rejected, but its saved pending record could not be cleared (" +
                errorText(e) +
                "). This garment remains blocked; no new generation will be sent.",
            );
          }
        }
      }
      if (!postBegan && !markerCleanupFailed) {
        releaseSubmission(ticket.accountId, product.id);
      }
      if (temporary.current) {
        await FS.deleteAsync(temporary.current, { idempotent: true }).catch(
          () => {},
        );
        temporary.current = null;
      }
      if (((!postBegan && !markerCleanupFailed) || terminal) &&
          submitted.current === ticket.accountId)
        submitted.current = null;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Screen contentContainerStyle={{ maxWidth: 704, gap: 12 }}>
      {product ? (
        <SelectedGarment name={product.name} brand={product.brandName} uri={garmentUri} />
      ) : (
        <Card>
          <AccountSection title="Choose a piece to try on" description="Start with a garment from the catalogue, then add your photo." />
          <Button label="Choose a garment" icon="image" onPress={() => navigate({ name: "prepare", brandId: route.brandId })} />
        </Card>
      )}
      {!!product && !ready && (
        <Card>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 24, backgroundColor: p.tint, alignItems: "center", justifyContent: "center" }}>
              <Icon name={prerequisite === "photo" ? "camera" : "user"} size={18} color={p.accent} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text accessibilityRole="header" style={{ color: p.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}>
                {checking ? "Getting your try-on ready" : prerequisite === "sign-in" ? "See it on you" : prerequisite === "photo" ? "Add your full-body photo" : "Let’s check your account"}
              </Text>
              <Text style={{ color: p.muted, fontSize: 13, lineHeight: 19 }}>
                {checking ? "We’ll check for a saved photo before you continue." : prerequisite === "sign-in" ? "Sign in, save a photo, then try this piece on. You’ll review and confirm before anything is generated." : prerequisite === "photo" ? "Save a clear, full-body photo in your account. You’ll review it here before generating a look." : "Your photo is hidden until we can verify your account and saved photo."}
              </Text>
            </View>
          </View>
         {checking ? (
  <AccountNotice compact busy message="Checking account and photo…" />
) : prerequisite === "photo" ? (
  <PhotoEditor onSaved={onPhotoSaved} />
) : prerequisite ? (
  <Button label={prerequisite === "sign-in" ? "Sign in to continue" : "Add an account photo"} onPress={() => navigate({ name: "login", productId: product?.id, brandId: route.brandId })} />
) : (
  <>
    <AccountNotice compact error={statusError} message={message} />
    <Button label="Retry account check" onPress={() => setCheckVersion((value) => value + 1)} />
    <Button label="Open account" secondary onPress={() => navigate({ name: "login" })} />
  </>
)}
        </Card>
      )}
      {!!product && !ready && !checking && (
        <View style={{ gap: 4 }}>
          <Button label="Prepare a photo locally" secondary icon="camera" onPress={() => navigate({ name: "prepare", productId: product.id, brandId: route.brandId })} />
          <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, textAlign: "center" }}>Camera preparation only. Nothing is uploaded or generated.</Text>
        </View>
      )}
      {!!product && ready && (
        <>
          {(busy || statusError) && <AccountNotice compact message={message} error={statusError} busy={busy} />}
          <Card>
            <AccountSection title={currentResult ? "Your generated look" : "Review your saved photo"} description={currentResult ? "Generated illustration, not a guarantee of size or physical fit." : "This is the photo that will be used for your try-on."} />
            {currentResult && resultImage.loading ? (
              <View
                style={{
                  minHeight: 180,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ActivityIndicator
                  color={p.accent}
                  accessibilityLabel="Loading generated try-on"
                />
              </View>
            ) : !previewError && (!currentResult || resultImage.uri) ? (
              <PhotoPreview
                compact={!currentResult}
                key={`${currentResult}:${previewVersion}`}
                source={{
                  uri:
                    currentResult && resultImage.uri
                      ? resultImage.uri
                      : configuredUrl("/api/users/me/photo"),
                  cache: "reload",
                }}
                label={currentResult ? "Generated try-on result" : "Saved account photo"}
                onLoadEnd={currentResult ? resultImage.onLoadEnd : undefined}
                onError={() => {
                  if (currentResult) resultImage.onLoadError();
                  setPreviewError(true);
                }}
              />
            ) : (
              <>
                <AccountNotice
                  compact
                  error
                  message={
                    resultImage.error ||
                    "The preview could not load. Retrying the image will not submit a new generation."
                  }
                />
                <Button label="Reload preview" secondary onPress={() => { setPreviewError(false); setPreviewVersion((value) => value + 1); }} />
              </>
            )}
          </Card>
          <Card>
            <AccountSection title="Confirm before generating" />
            <Body>
              Your saved photo and this garment are sent through Fashion Centre
              to its configured provider (the existing backend uses Pruna).
              Processing may incur service charges. Review the service’s current
              pricing, privacy and retention terms first.
            </Body>
            <ConsentRow
              checked={consent}
              onChange={setConsent}
              disabled={busy}
              label="I have permission to use these images and consent to sending my saved photo and this garment to the configured provider for this generation."
            />
            <Button
              busy={busy}
              label={busy ? "Generating…" : currentResult ? "Generate another look" : "Generate with saved photo"}
              disabled={!product || !ready || !consent || busy || (!!activeAccountId && submitted.current === activeAccountId) || accountSubmissionPending}
              onPress={() => {
                reviewedTicket.current = accountTicket.current;
                setConfirming(true);
              }}
            />
            {!busy && accountSubmissionPending && (
              <AccountNotice compact title="Submission protected" message="An earlier submission has an unknown outcome. Check the service before trying again; this garment stays blocked for this app session." />
            )}
          </Card>
          <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>
            Leaving pauses progress checks. Wait for a confirmed result or failure before trying this garment again.
          </Text>
        </>
      )}
      <Modal
  visible={confirming}
  transparent
  animationType="fade"
  onRequestClose={() => setConfirming(false)}
>
  <View
    accessibilityViewIsModal
    style={{
      flex: 1,
      backgroundColor: "#00000088",
      justifyContent: "center",
      padding: 20,
    }}
  >
    <View
      style={{
        backgroundColor: p.surface,
        borderColor: p.line,
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        gap: 8,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: p.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}
      >
        Send image for try-on?
      </Text>
      <Text style={{ color: p.muted, fontSize: 13, lineHeight: 19 }}>
        This will generate one look from your saved photo and this garment.
      </Text>
      <Button
        label="Generate once"
        onPress={() => {
          const reviewed = reviewedTicket.current;
          setConfirming(false);
          if (reviewed && reviewed === accountTicket.current && alive.current) void run();
        }}
      />
      <Button secondary label="Cancel" onPress={() => setConfirming(false)} />
    </View>
  </View>
</Modal>
    </Screen>
  );
}
function ActiveAccountScreen(props: Props) {
  const { route, navigate } = props;
  const { products } = useApp();
  const p = usePalette();
  const scopedProducts = products.filter(
    (p) => !route.brandId || p.brandId === route.brandId,
  );
  const product = scopedProducts.find((p) => p.id === route.productId);
  let garmentUri = "";
  if (product) {
    try {
      garmentUri = safeGarmentUrl(
        product.image,
        product.image.startsWith("/") ? new URL(apiUrl("/")).origin : "",
      );
    } catch {}
  }
  const [inspectedGarment, setInspectedGarment] = useState<{
    productId: string;
    image: string;
    width: number;
    height: number;
  } | null>(null);
  const [garmentFailure, setGarmentFailure] = useState<{
    productId: string;
    image: string;
    message: string;
  } | null>(null);
  const [inspectionVersion, setInspectionVersion] = useState(0);
  const garmentInfo =
    inspectedGarment?.productId === product?.id &&
    inspectedGarment?.image === product?.image
      ? inspectedGarment
      : null;
  const garmentError =
    garmentFailure &&
    garmentFailure.productId === product?.id &&
    garmentFailure.image === product?.image
      ? garmentFailure.message
      : "";
  useEffect(() => {
    let active = true;
    setInspectedGarment(null);
    setGarmentFailure(null);
    if (route.name !== "prepare" || !product) return;
    const fail = () => {
      if (active)
        setGarmentFailure({
          productId: product.id,
          image: product.image,
          message:
            "The garment image could not load. Check your connection or choose another garment.",
        });
    };
    try {
      const origin = product.image.startsWith("/")
        ? new URL(apiUrl("/")).origin
        : "";
      const uri = safeGarmentUrl(product.image, origin);
      Image.getSize(
        uri,
        (width, height) => {
          if (!active) return;
          if (
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width <= 0 ||
            height <= 0
          ) {
            fail();
            return;
          }
          setInspectedGarment({
            productId: product.id,
            image: product.image,
            width,
            height,
          });
        },
        fail,
      );
    } catch {
      fail();
    }
    return () => {
      active = false;
    };
  }, [route.name, product?.id, product?.image, inspectionVersion]);
  const [studioLogin, setStudioLogin] = useState(false);
  if (route.name === "prepare" && !route.productId) {
    return studioLogin ? <Login studio simulation={false} browse={() => setStudioLogin(false)} openMerchant={() => navigate({name: "owner"})}/> :
      <TryOnStudio scope={route.brandId} navigate={navigate} signIn={() => setStudioLogin(true)} />;
  }
  if (route.name === "login" || route.name === "login-demo")
    return <Login key={route.name} simulation={route.name === "login-demo"} studio={!!route.productId} onPhotoSaved={props.onPhotoSaved} browse={() => navigate(route.productId ? { name: "try-on", productId: route.productId, brandId: route.brandId } : { name: "home" })} openMerchant={() => navigate({ name: "owner" })} />;
  if (route.name === "try-on")
    return <SavedTryOn key={route.productId} {...props} />;
  return (
    <Screen contentContainerStyle={{ maxWidth: 704, gap: 12 }}>
      <View style={{ gap: 6, paddingTop: 4, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: p.line }}>
        <Badge>Local photo studio</Badge>
        <Title>Prepare your next look</Title>
        <Body>
          Pair a garment with your photo. Nothing is uploaded or generated here.
        </Body>
        <View accessibilityLabel="Photo preparation: choose a piece, prepare your photo, review locally" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingTop: 2 }}>
          {["01 / Choose", "02 / Prepare", "03 / Review"].map((label) => (
            <Text key={label} style={{ color: p.accent, fontSize: 11, lineHeight: 16, fontWeight: "600" }}>{label}</Text>
          ))}
        </View>
      </View>
      <Card>
        <AccountSection
          step="Step 1 · The garment"
          title="Choose your piece"
          description="Select a catalogue reference for your local preview."
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          {scopedProducts.map((item) => {
            const selected = item.id === product?.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${item.brandName}, ${item.name}`}
                accessibilityState={{ selected }}
                onPress={() =>
                  navigate({
                    name: "prepare",
                    productId: item.id,
                    brandId: route.brandId,
                  })
                }
                style={({ pressed }) => ({
                  width: 144,
                  minHeight: 64,
                  padding: 10,
                  borderRadius: 24,
                  gap: 4,
                  borderWidth: 1,
                  borderColor: selected ? p.accent : p.line,
                  backgroundColor: selected ? p.tint : p.surface,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text
                  style={{
                    color: selected ? p.accent : p.muted,
                    fontSize: 11,
                    lineHeight: 16,
                    fontWeight: "700",
                  }}
                >
                  {selected ? "✓ SELECTED" : item.brandName}
                </Text>
                <Text
                  style={{
                    color: p.text,
                    fontSize: 14,
                    lineHeight: 20,
                    fontWeight: "600",
                  }}
                >
                  {item.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {!scopedProducts.length && (
          <AccountNotice
            title="No garments available"
            message="Enable this store’s catalogue to prepare a look."
          />
        )}
        {product && (
          <>
            <AccountSection
              title={product.name}
              description={product.brandName}
            />
            {!!garmentUri && !garmentError && (
              <PhotoPreview
                key={product.id + ":" + inspectionVersion}
                compact
                source={{ uri: garmentUri }}
                label={"Garment reference: " + product.name}
                onError={() => {
                  setInspectedGarment(null);
                  setGarmentFailure({
                    productId: product.id,
                    image: product.image,
                    message:
                      "The garment preview could not load. Retry or choose another garment before reviewing.",
                  });
                }}
              />
            )}
            {garmentInfo && (
              <>
                <Text
                  style={{ color: p.muted, fontSize: 12, textAlign: "center" }}
                >
                  Reference image · {garmentInfo.width} × {garmentInfo.height}{" "}
                  pixels
                </Text>
                {!!resolutionWarning(garmentInfo.width, garmentInfo.height) && (
                  <AccountNotice
                    message={resolutionWarning(
                      garmentInfo.width,
                      garmentInfo.height,
                    )}
                  />
                )}
              </>
            )}
            {!!garmentError && (
              <>
                <AccountNotice message={garmentError} error />
                <Button
                  label="Retry garment check"
                  secondary
                  onPress={() => setInspectionVersion((v) => v + 1)}
                />
              </>
            )}
            {!garmentInfo && !garmentError && (
              <AccountNotice
                busy
                message="Checking garment image dimensions…"
              />
            )}
            <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>
              One catalogue reference is supplied. No extra detail or
              higher-resolution image is invented. Choose a clear, unobstructed
              garment in good light.
            </Text>
          </>
        )}
      </Card>
      {product && (
        <>
          <Card>
            <AccountSection
              title="Try on this garment"
              description="Use your saved account photo. You’ll review it before generation."
            />
            <Button
              label="Continue to try-on"
              onPress={() =>
                navigate({
                  name: "try-on",
                  productId: product.id,
                  brandId: route.brandId,
                })
              }
            />
          </Card>
          <PhotoEditor
            key={product.id}
          />
        </>
      )}
      
    </Screen>
  );
}
/** Native stacks retain blurred routes: explicitly unmount transient photos and requests. */
export function AccountScreen(props: Props) {
  const focused = useIsFocused();
  const isLogin = props.route.name === "login" || props.route.name === "login-demo";
const isTryOn = props.route.name === "try-on";
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setForeground(state === "active" || isPickingLibraryPhoto()),
    );
    return () => subscription.remove();
  }, []);
// Login stays on screen during the transition
if (!isLogin && (!focused || (isTryOn && !foreground)))
  return (
    <Screen>
      {isTryOn ? (
        <Body>Try-on paused. An already submitted provider job may continue.</Body>
      ) : null}
    </Screen>
  );

return <ActiveAccountScreen {...props} />;
}
function SignedInAccount({
  demo,
  studio,
  busy,
  hasPhoto,
  photoVersion,
  photoError,
  editing,
  onEdit,
  onCancelEdit,
  onPhotoError,
  onPhotoLoad,
  onRetryPhoto,
  onSaved,
  onBrowse,
  onLogout,
  onRestartDemo,
}: {
  demo: boolean;
  studio: boolean;
  busy: boolean;
  hasPhoto: boolean | undefined;
  photoVersion: number;
  photoError: boolean;
  editing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onPhotoError: () => void;
  onPhotoLoad: () => void;
  onRetryPhoto: () => void;
  onSaved: () => void;
  onBrowse: () => void;
  onLogout: () => void;
  onRestartDemo: () => void;
}) {
  const p = usePalette();

  if (demo)
    return (
      <Screen contentContainerStyle={{ maxWidth: 704, gap: 12 }}>
        <Title>You’re all set</Title>
        <Body>Demo complete. Local favourites stay on this device.</Body>
        <Button label="Restart demo" onPress={onRestartDemo} />
      </Screen>
    );

  const hasSavedPhoto = hasPhoto !== false;

  return (
    <Screen contentContainerStyle={{ maxWidth: 704, gap: 12 }}>
      <View
        style={{
          gap: 6,
          paddingTop: 4,
          paddingBottom: 10,
          borderBottomWidth: 1,
          borderBottomColor: p.line,
        }}
      >
        <Title>Your photo</Title>
        <Body>
          {hasSavedPhoto
            ? "This photo is used for your try-ons."
            : "Add a clear, full-body photo to start trying on pieces."}
        </Body>
      </View>

{hasSavedPhoto && (
  <Card>
    {!photoError ? (
      <PhotoPreview
        compact
        key={photoVersion}
        source={{
          uri: configuredUrl("/api/users/me/photo?v=" + photoVersion),
          cache: "reload",
        }}
        onError={onPhotoError}
        onLoad={onPhotoLoad}
        label="Saved account photo"
      />
    ) : (
      <>
        <AccountNotice message="Your photo couldn’t load. Check your connection and try again." />
        <Button label="Retry" secondary onPress={onRetryPhoto} />
      </>
    )}
  </Card>
)}

{!hasSavedPhoto ? (
  <PhotoEditor onSaved={onSaved} />
) : editing ? (
  <>
    <PhotoEditor onSaved={onSaved} />
    <Button label="Cancel" secondary onPress={onCancelEdit} />
  </>
) : (
  <Button label="Replace photo" secondary onPress={onEdit} />
)}
      {/* {editing ? (
        <>
          <PhotoEditor onSaved={onSaved} />
          <Button label="Cancel" secondary onPress={onCancelEdit} />
        </>
      ) : (
        <Button
          label={hasSavedPhoto ? "Replace photo" : "Add photo"}
          secondary
          onPress={onEdit}
        />
      )} */}

      <Button
        label={studio ? "Return to Try On" : "Start browsing"}
        onPress={onBrowse}
      />

      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={onLogout}
        style={{
          alignSelf: "center",
          minHeight: metrics.touch,
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            color: p.muted,
            fontSize: 14,
            textDecorationLine: "underline",
          }}
        >
          {busy ? "Signing out…" : "Sign out"}
        </Text>
      </Pressable>
    </Screen>
  );
}