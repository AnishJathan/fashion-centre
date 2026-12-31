import React, { useEffect, useMemo, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import { Text } from "./Typography";
import { ActivityIndicator, AppState, Image, View, useWindowDimensions } from "react-native";
import { ProfileOptions } from "./ProfileOptions";
import type { Route } from "./navigation";
import { apiFetch } from "./core/api";
import { Badge, Body, Button, Card, Heading, Icon, Screen, Title, usePalette } from "./ui";
import { matchProducts } from "./styleMatching";
import { ProductGrid } from "./ShoppingComponents";
import { useApp } from "./state";
import {
  profileGridColumns,
  tryOnSession,
  verifyProfileAccount,
  type AccountTicket,
  type ProfileAccount,
  type SessionLook,
} from "./profileSession";
import { useAuthenticatedTryOnResult } from "./photo/useAuthenticatedTryOnResult";

type Props = { navigate: (route: Route) => void };
type Verified = { account: ProfileAccount; ticket: AccountTicket };
type Phase = "loading" | "ready" | "signed-out" | "unavailable";
let lastVerified: Verified | null = null;

// Returns null after sign-out or an account change
const cached = () =>
  lastVerified && tryOnSession.current(lastVerified.ticket) ? lastVerified : null;

export function PersonalProfile(props: Props) {
  // Unmount private image views on every navigation away, then verify again on return.
  const focused = useIsFocused();
  return focused ? <ActivePersonalProfile {...props} /> : <View />;
}

function ActivePersonalProfile({ navigate }: Props) {
  const p = usePalette();
  const app = useApp();
  const { width, fontScale } = useWindowDimensions();
  const [contentWidth, setContentWidth] = useState(0);

  const [retry, setRetry] = useState(0);
  const [, setRevision] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState !== "background" && AppState.currentState !== "inactive");

  const [phase, setPhase] = useState<Phase>(() => (cached() ? "ready" : "loading"));
const [verified, setVerified] = useState<Verified | null>(cached);

  useEffect(() => tryOnSession.subscribe(() => setRevision((value) => value + 1)), []);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      if (state === "active") setRetry((value) => value + 1);

    });
    return () => listener.remove();
  }, []);
useEffect(() => {
  const abort = new AbortController();
  const known = cached();
  setVerified(known);
  setPhase(known ? "ready" : "loading");
  if (foreground) {
    void verifyProfileAccount(
      () => apiFetch("/api/auth/me?include=contact", { signal: abort.signal, cache: "no-store" }),
      () => !abort.signal.aborted,
    ).then((result) => {
      if (abort.signal.aborted) return;
      lastVerified = result;
      setVerified(result);
      setPhase(result ? "ready" : "signed-out");
    }).catch(() => {
      if (!abort.signal.aborted) setPhase("unavailable");
    });
  }
  return () => abort.abort();
}, [retry, foreground]);
const ready = phase === "ready" && !!verified && tryOnSession.current(verified.ticket);
  const account = ready ? verified.account : null;
  const looks = ready ? tryOnSession.read(verified.ticket) : [];
  const styleRecommendations = useMemo(
    () => matchProducts(app.products, app.stylePreferences),
    [app.products, app.stylePreferences],
  );
  const hasSavedStylePreferences =
  app.stylePreferences.occasions.length > 0 &&
  app.stylePreferences.styles.length > 0 &&
  app.stylePreferences.categories.length > 0 &&
  app.stylePreferences.colours.length > 0 &&
  (app.stylePreferences.fitPreferences?.length ?? 0) > 0 &&
  app.stylePreferences.priorities.length > 0 &&
  !!app.stylePreferences.budget;
  const unavailable = phase === "unavailable" || (phase === "ready" && !ready);
  const gridWidth = contentWidth || Math.min(width - 24, 680);
  const columns = profileGridColumns(gridWidth, fontScale);
  // Account for real gaps instead of percentages that wrap a second card off the row.
  const cardWidth = columns === 1 ? "100%" : Math.max(0, (gridWidth - (columns - 1) * 10) / columns);
  if (phase === "loading") {
  return (
    <Screen>
      <ActivityIndicator color={p.accent} accessibilityLabel="Checking your account" />
    </Screen>
  );
}
  return (
    <Screen contentContainerStyle={{ maxWidth: 704, gap: 12 }}>
      <View style={{ gap: 4, paddingTop: 8 }}>
        <Title>{account?.firstName ? `Hi, ${account.firstName}` : "Your profile"}</Title>
        <Body>
          {account
            ? account.phone || "Signed in"
            : "Your shopping, preferences and try-ons."}
        </Body>
      </View>
      {phase === "signed-out" && <Button label="Sign in" onPress={() => navigate({name:"login"})}/>}
      <ProfileOptions key={account?.id || 'guest'} account={account} navigate={navigate} refresh={() => setRetry(value => value + 1)} />
        {account && !app.stylePreferencesLoading && (
        <Button
          secondary
          label={
            hasSavedStylePreferences
              ? "Edit Style Preferences"
              : "Discover your style"
          }
          onPress={() => navigate({ name: "style-analysis" })}
        />
      )}

      {account && !app.stylePreferencesLoading && hasSavedStylePreferences && (
        <View
          style={{
            padding: 14,
            gap: 12,
            borderRadius: 24,
            backgroundColor: p.surface,
            borderWidth: 1,
            borderColor: p.line,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ color: p.text, fontSize: 17, fontWeight: "700" }}
          >
            Your Style Preferences
          </Text>

          {[
            { label: "Occasions", values: app.stylePreferences.occasions },
            { label: "Styles", values: app.stylePreferences.styles },
            { label: "Categories", values: app.stylePreferences.categories },
            { label: "Colours", values: app.stylePreferences.colours },
            { label: "Fit preferences", values: app.stylePreferences.fitPreferences ?? [] },
            { label: "Shopping priorities", values: app.stylePreferences.priorities },
            { label: "Budget", values: app.stylePreferences.budget ? [app.stylePreferences.budget] : [] },
          ].map((item) => (
            <View key={item.label} style={{ gap: 3 }}>
              <Text style={{ color: p.accent, fontSize: 12, fontWeight: "700" }}>
                {item.label}
              </Text>
              <Text style={{ color: p.text, fontSize: 13, lineHeight: 19 }}>
                {item.values.join(", ") || "Not selected"}
              </Text>
            </View>
          ))}
        </View>
      )}

      {account && !app.stylePreferencesLoading && hasSavedStylePreferences && (
      <View style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <Text
            accessibilityRole="header"
            style={{ color: p.text, fontSize: 17, fontWeight: "700" }}
          >
            Recommended for You
          </Text>
          <Body>
            Products ranked using your saved style preferences.
          </Body>
        </View>

        {styleRecommendations.length === 0 ? (
          <ProfileNotice
            title="No products available yet"
            description="Recommendations will appear when products are added to the Fashion Centre catalogue."
            icon="info"
          />
        ) : (
          <ProductGrid
            products={styleRecommendations.slice(0, 6).map((match) => match.product)}
            onView={(product) =>
              navigate({
                name: "product",
                productId: product.id,
                brandId: product.brandId,
              })
            }
            onTryOn={(product) =>
              navigate({
                name: "try-on",
                productId: product.id,
                brandId: product.brandId,
              })
            }
          />
        )}
      </View>
    )}

      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: p.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}>Your try-ons</Text>
        {ready && <Text accessibilityLabel={`${looks.length} completed try-ons in this app session`} style={{ paddingHorizontal: 10, paddingVertical: 4, backgroundColor: p.tint, color: p.accent, borderRadius: 24, fontSize: 12, fontWeight: "700" }}>{looks.length}</Text>}
      </View>
      {(!foreground) ? (
        <View accessibilityLiveRegion="polite" style={{ padding: 12, gap: 8, alignItems: "center", backgroundColor: p.surface, borderRadius: 24 }}>
          <ActivityIndicator color={p.accent} accessibilityLabel="Checking your account" />
          <Body>Checking your account before showing your results…</Body>
        </View>
      ) : unavailable ? (
        <ProfileNotice title="Your looks are hidden" description="We couldn’t verify your account. Check your connection and try again to view this session’s results." icon="info">
          <Button label="Retry account check" secondary onPress={() => setRetry((value) => value + 1)} />
          <Button label="Open account" secondary onPress={() => navigate({ name: "login" })} />
        </ProfileNotice>
      ) : phase === "signed-out" ? (
        <ProfileNotice title="A space for your looks" description="Sign in to see try-ons completed during this app session." icon="image">
          <Button label="Explore Try On" secondary icon="camera" onPress={() => navigate({ name: "prepare" })} />
        </ProfileNotice>
      ) : looks.length === 0 ? (
        <ProfileNotice title="Your next look starts here" description="No completed try-ons in this app session yet. Choose a piece to get started." icon="camera">
          <Button label="Try on a piece" icon="camera" onPress={() => navigate({ name: "prepare" })} />
        </ProfileNotice>
      ) : (
        <View onLayout={(event) => setContentWidth(event.nativeEvent.layout.width)} style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <Text style={{ color: p.muted, flex: 1, fontSize: 12, lineHeight: 18 }}>Recent results · This app session</Text>
            <Button label="New try-on" secondary icon="plus" onPress={() => navigate({ name: "prepare" })} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 }}>
            {looks.map((look) => <View key={look.jobId} style={{ width: cardWidth }}><CompletedLook look={look} ticket={verified?.ticket ?? null} /></View>)}
          </View>
        </View>
      )}

      {/* <ProfileOptions
        key={account?.id || "guest"}
        account={account}
        navigate={navigate}
        refresh={() => setRetry((value) => value + 1)}
      />

      <View style={{ gap: 10, paddingTop: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Heading>Your try-ons</Heading>
          {ready && (
            <Badge>{looks.length} this session</Badge>
          )}
        </View>

        {(!foreground) ? (
          <Card>
            <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <ActivityIndicator color={p.accent} accessibilityLabel="Checking your account" />
              <Body>Checking your account…</Body>
            </View>
          </Card>
        ) : unavailable ? (
          <Card>
            <Body>We couldn’t verify your account. Check your connection and try again.</Body>
            <Button label="Retry account check" secondary onPress={() => setRetry((value) => value + 1)} />
            <Button label="Open account" secondary onPress={() => navigate({ name: "login" })} />
          </Card>
        ) : phase === "signed-out" ? (
          <Card>
            <Body>Sign in to see try-ons you complete in this app session.</Body>
            <Button label="Explore Try On" secondary onPress={() => navigate({ name: "prepare" })} />
          </Card>
        ) : looks.length === 0 ? (
          <Card>
            <Body>No completed try-ons in this session yet.</Body>
            <Button label="Try on a piece" onPress={() => navigate({ name: "prepare" })} />
          </Card>
        ) : (
          <View onLayout={(event) => setContentWidth(event.nativeEvent.layout.width)} style={{ gap: 10 }}>
            <Button label="New try-on" secondary onPress={() => navigate({ name: "prepare" })} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 }}>
              {looks.map((look) => (
                <View key={look.jobId} style={{ width: cardWidth }}>
                  <CompletedLook look={look} />
                </View>
              ))}
            </View>
          </View>
        )}
      </View> */}

      <Body>
        Only successful results from this app session appear here. The list clears when you sign out or restart the app.
      </Body>
    </Screen>
  );
}

function ProfileNotice({ title, description, icon, children }: React.PropsWithChildren<{ title: string; description: string; icon: "image" | "camera" | "info" }>) {
  const p = usePalette();
  return <View style={{ padding: 12, gap: 10, borderRadius: 24, backgroundColor: p.surface, borderWidth: 1, borderColor: p.line }}>
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 32, height: 32, flexShrink: 0, borderRadius: 24, backgroundColor: p.tint, alignItems: "center", justifyContent: "center" }}><Icon name={icon} size={18} color={p.accent} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text accessibilityRole="header" style={{ color: p.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}>{title}</Text>
        <Text style={{ color: p.muted, fontSize: 14, lineHeight: 20 }}>{description}</Text>
      </View>
    </View>
    {children}
  </View>;
}

function CompletedLook({
  look,
  ticket,
}: {
  look: SessionLook;
  ticket: AccountTicket | null;
}) {
  const p = usePalette();
  const [imageLoading, setImageLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const resultImage = useAuthenticatedTryOnResult(look.jobId, ticket, retry);
  const loading =
    resultImage.loading || (!!resultImage.uri && imageLoading && !failed);
  const failedResult =
    failed || !!resultImage.error || (!resultImage.uri && !resultImage.loading);
  return <View style={{ borderRadius: 24, borderWidth: 1, borderColor: p.line, backgroundColor: p.surface, overflow: "hidden" }}>
    <View style={{ aspectRatio: 3 / 4, backgroundColor: p.tint }}>
      {!failedResult && !!resultImage.uri && <Image
        key={`${retry}:${resultImage.uri}`}
        source={{ uri: resultImage.uri, cache: "reload" }}
        resizeMode="contain"
        accessibilityLabel={`Your generated try-on: ${look.productName}`}
        style={{ width: "100%", height: "100%" }}
        onLoadStart={() => setImageLoading(true)}
        onLoad={() => setImageLoading(false)}
        onLoadEnd={resultImage.onLoadEnd}
        onError={() => {
          resultImage.onLoadError();
          setFailed(true);
        }}
      />}
      {failedResult ? <View style={{ position: "absolute", inset: 0, gap: 10, padding: 10, alignItems: "center", justifyContent: "center" }}>
        <Icon name="image" size={24} color={p.muted} />
        <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, textAlign: "center" }}>This result is unavailable.</Text>
        <Button label="Reload image" secondary onPress={() => { setFailed(false); setImageLoading(true); setRetry((value) => value + 1); }} />
      </View> : loading && <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", backgroundColor: p.tint }}>
        <ActivityIndicator color={p.accent} accessibilityLabel="Loading completed try-on" />
      </View>}
    </View>
    <View style={{ gap: 4, padding: 8 }}>
      <Text style={{ color: p.accent, fontSize: 11, lineHeight: 16, fontWeight: "700" }}>{look.brandName}</Text>
      <Text style={{ color: p.text, fontSize: 13, lineHeight: 18, fontWeight: "600" }}>{look.productName}</Text>
      <Text style={{ color: p.muted, fontSize: 11, lineHeight: 16 }}>{new Date(look.completedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · Generated illustration</Text>
    </View>
  </View>;
}
