import React, { useEffect, useRef, useState } from "react";
import { Text } from "./src/Typography";
import Svg, { Path } from "react-native-svg";
import { apiFetch } from "./src/core/api";
import { parseProfileAccount } from "./src/profileSession";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import {
  NavigationContainer,
  createNavigationContainerRef,
  DarkTheme,
  DefaultTheme,
} from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { BlurTargetView } from "expo-blur";
import { useFonts } from "expo-font";
import { MotionProvider, useReducedMotion } from "./src/Motion";
import { displayFont, metrics, palettes } from "./src/design";
import { StatusBar } from "expo-status-bar";
import * as Linking from "expo-linking";
import { AppProvider, useApp } from "./src/state";
import { ShoppingScreen } from "./src/ShoppingScreens";
import { SettingsScreen } from "./src/SettingsScreens";
import { AccountScreen } from "./src/AccountScreens";
import {
  DockInset,
  Body,
  Button,
  Icon,
  IconButton,
  PaletteProvider,
  Screen,
  Title,
  usePalette,
} from "./src/ui";
import { brandExperience } from "./src/brandExperience";
import { AppMark, BrandMark } from "./src/BrandMark";
import { LaunchReveal } from "./src/LaunchReveal";
import { bottomNavFrame, isRootTab, tabDestination, tryOnDestination, type BottomTabName } from "./src/shellPresentation";
import { NavBar } from "./src/NavBar";
import { StyleAssistant } from "./src/StyleAssistant.tsx";
import { StyleAnalysisScreen } from "./src/StyleAnalysisScreen";
import { hasCompleteStylePreferences, quizSession } from "./src/styleAnalysis";
import {
  cleanRoute,
  parseLink,
  routeNames,
  scopeRoute,
  type Route,
  type RouteName,
} from "./src/navigation";
import {
  initializePushNotifications,
  listenForForegroundNotifications,
  listenForTokenRefresh,
} from "./src/services/notifications";

type Params = Omit<Route, "name">;
type Routes = { [K in RouteName]: Params | undefined };
const Stack = createNativeStackNavigator<Routes>();
const navigationRef = createNavigationContainerRef<Routes>();
const labels: Record<RouteName, string> = {
  home: "Fashion Centre",
  brands: "Stores",
  brand: "Brand Centre",
  stores: "Demo stores",
  product: "The collection",
  cart: "Bag & orders",
  checkout: "Demo checkout",
  orders: "Bag & orders",
  order: "Order record",
  profile: "Profile",
  "style-analysis": "Style Analysis",
  settings: "Settings",
  owner: "For brands",
  login: "Your account",
  "login-demo": "OTP simulation",
  prepare: "Try-on studio",
  photos: "Catalogue photos",
  "try-on": "Saved-photo try-on",
};

function Shell(props: NativeStackScreenProps<Routes>) {
  const app = useApp();
  const route = cleanRoute({ ...props.route.params, name: props.route.name as RouteName });
  const brand = app.brands.find(item => item.id === route.brandId);
  return <PaletteProvider palette={brand ? brandExperience(brand.id, app.theme).palette : undefined}><ShellContent {...props} /></PaletteProvider>;
}

function ShellContent({
  route: nativeRoute,
  navigation,
}: NativeStackScreenProps<Routes>) {
  const app = useApp(),
    palette = usePalette(),
    insets = useSafeAreaInsets();
  const { height: viewportHeight } = useWindowDimensions();
  const route = cleanRoute({
    ...nativeRoute.params,
    name: nativeRoute.name as RouteName,
  });

    async function needsStyleQuiz(): Promise<boolean> {
    if (quizSession.dismissed) return false;
    try {
      const response = await apiFetch("/api/auth/me", { method: "GET", cache: "no-store" });
      if (!response.ok) return false;
      const account = parseProfileAccount(await response.json());
      if (!account) return false;
      const prefs = await app.loadStylePreferences(account.id);
      return !hasCompleteStylePreferences(prefs);
    } catch {
      return false;
    }
  }

  const go = async (next: Route) => {
      const scoped = scopeRoute(next, route),
        { name, ...params } = scoped;

            if (
        ["login", "prepare"].includes(route.name) &&
        ["home", "brands", "brand"].includes(name) &&
        (await needsStyleQuiz())
      ) {
        navigation.navigate("style-analysis");
        return;
      }

      if (name === "style-analysis") {
        try {
          const response = await apiFetch("/api/auth/me", {
            method: "GET",
            cache: "no-store",
          });

          if (response.status === 401) {
            navigation.navigate("login");
            return;
          }

          if (!response.ok) {
            Alert.alert(
              "Unable to verify account",
              "Please try again when you have an internet connection.",
            );
            return;
          }

          const account = parseProfileAccount(await response.json());

          if (!account) {
            Alert.alert(
              "Account verification failed",
              "Please sign in again to access Style Analysis.",
            );
            navigation.navigate("login");
            return;
          }
          await app.loadStylePreferences(account.id);
        } catch {
          Alert.alert(
            "Connection error",
            "We couldn't verify your account. Please try again.",
          );
          return;
        }
      }

      if (["cart", "orders"].includes(route.name) && ["cart", "orders"].includes(name)) {
        if (name !== route.name || scoped.brandId !== route.brandId)
          navigation.replace(name, params);
        return;
      }

      if (route.name === "photos" && name === "product") {
        navigation.popTo("product", params);
        return;
      }

      navigation.navigate(name, params);
    };
    
      const handleAccountPhotoSaved = async () => {
    try {
      const response = await apiFetch("/api/auth/me", {
        method: "GET",
        cache: "no-store",
      });

      if (response.status === 401) {
        navigation.navigate("login");
        return;
      }

      if (!response.ok) {
        throw new Error("Unable to verify your account.");
      }

      const account = parseProfileAccount(await response.json());

      if (!account) {
        navigation.navigate("login");
        return;
      }

      const preferences = await app.loadStylePreferences(account.id);

      navigation.navigate(
        hasCompleteStylePreferences(preferences) || quizSession.dismissed
          ? "home"
          : "style-analysis",
      );
    } catch {
      Alert.alert(
        "Unable to load Style Analysis",
        "Your photo was saved, but we couldn't load your style preferences. Please try again.",
      );
    }
  };

  const back = () =>
    route.name === "photos" && route.productId
      ? navigation.popTo("product", {
          productId: route.productId,
          brandId: route.brandId,
        })
      : navigation.canGoBack()
        ? navigation.goBack()
        : route.name === "settings"
          ? navigation.replace("profile", route.brandId ? { brandId: route.brandId } : {})
          : navigation.replace("home");
  const brand = app.brands.find((b) => b.id === route.brandId);

  const exitStore = () => navigation.reset({ index: 0, routes: [{ name: "home" }] });
  const showTabs = showsDock(route);
  const brandRoot = route.name === "brand" || route.name === "home";
  useEffect(() => {
    const identity = brand ? brandExperience(brand.id, app.theme) : undefined;
    const home = route.name === "home" && !route.brandId;   
    navigation.setOptions({
      title: brand ? brand.name : labels[route.name],
      headerStyle: { backgroundColor: palette.surface },
      headerTintColor: palette.text,
      headerTitleStyle: { fontSize: 16, fontWeight: "700" },
      contentStyle: { backgroundColor: palette.background },
      // The identity row stays stable. Return and store navigation sit below it.
      header: () => (
        <PaletteProvider palette={palette}><View style={{ paddingTop: insets.top+12, paddingLeft: Math.max(metrics.gap, insets.left), paddingRight: Math.max(metrics.gap, insets.right), backgroundColor: palette.header, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingBottom: home ? 15 : 8, gap: home ? 6 : 0 }}>
          {home ? (
            <>
              <View testID="compact-shell-header" style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => go({ name: "login" })} style={{ width: 44, height: 44, borderRadius: 22, overflow: "hidden" }}>
                <AppMark background={palette.accent} ink={palette.onAccent} size={40} />
              </Pressable>
                <Text accessibilityRole="header" style={{ flex: 1, textAlign: "center", color: palette.text, fontFamily: displayFont, fontSize: 20, lineHeight: 22, letterSpacing: 1 }}>Fashion Centre</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Notifications" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: palette.tint, alignItems: "center", justifyContent: "center" }}>
                  <Svg width={20} height={20} viewBox="0 0 24 24" accessible={false}>
                    <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" fill="none" stroke={palette.text} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
                    <Path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" fill="none" stroke={palette.text} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                  <View style={{ position: "absolute", top: 9, right: 10, width: 10, height: 10, borderRadius: 5, backgroundColor: palette.accent, borderWidth: 2, borderColor: palette.tint }} />
                </Pressable>
              </View>

            </>
                  ) : (
            <>
              <View
                testID="compact-shell-header"
                style={{
                  minHeight: 48,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                {!!brand && (
                  <BrandMark id={brand.id} name={brand.name} size={24} />
                )}

                <View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    paddingHorizontal: 4,
                    paddingVertical: 5,
                  }}
                >
                  <Text
                    accessibilityRole="header"
                    style={{
                      color: palette.text,
                      fontSize: 21,
                      lineHeight: 27,
                      fontFamily: displayFont,
                    }}
                  >
                    {brand?.name ||
                      (route.name === "login"
                        ? "Fashion Centre"
                        : labels[route.name])}
                  </Text>

                  {!!route.brandId && brandRoot && (
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      Storefront
                    </Text>
                  )}

                  {!!route.brandId && !brandRoot && (
                    <Text
                      style={{
                        color: palette.muted,
                        fontSize: 12,
                        lineHeight: 16,
                      }}
                    >
                      {labels[route.name]}
                    </Text>
                  )}
                </View>

                {showTabs && (
                  <StyleAssistant
                    products={app.products}
                    onNavigate={go}
                    brandId={route.brandId}
                    currentProductId={route.productId}
                    catalogueLoading={app.catalogueLoading}
                    catalogueError={app.catalogueError}
                    launcherMode="inline"
                  />
                )}

                {route.name === "profile" && (
                  <IconButton
                    name="settings"
                    label="Open settings"
                    onPress={() => go({ name: "settings" })}
                  />
                )}
              </View>

              {(!isRootTab(route.name) || !!route.brandId) && (
                <View
                  testID="shell-return-row"
                  style={{
                    minHeight: metrics.touch,
                    flexDirection: "row",
                    alignItems: "center",
                  }}
                >
                  {!!route.brandId && brandRoot ? (
                    <IconButton
                      name="arrow-left"
                      caption="Marketplace"
                      label="Exit store view and return to Fashion Centre"
                      onPress={exitStore}
                    />
                  ) : (
                    <IconButton
                      name="arrow-left"
                      caption="Back"
                      label="Go back"
                      onPress={back}
                    />
                  )}

                  <View style={{ flex: 1 }} />

                  {!!route.brandId && (
                    <IconButton
                      name="grid"
                      label={`Switch store, current store ${
                        brand?.name || route.brandId
                      }`}
                      onPress={() => go({ name: "brands" })}
                    />
                  )}

                  {!!route.brandId && !brandRoot && (
                    <IconButton
                      name="home"
                      label="Exit store view and return to Fashion Centre"
                      onPress={exitStore}
                    />
                  )}
                </View>
              )}
            </>
          )}
  <View style={{ flex: 1 }} />
  
        </View></PaletteProvider>
      ),
    });
  }, [navigation, route.name, route.brandId, route.productId, brand?.name, app.theme, app.products, app.catalogueLoading, app.catalogueError, showTabs, palette.surface, palette.text, palette.background, palette.line, palette.tint, palette.accent, palette.muted, insets.top, insets.left, insets.right]);
  const isAccount = ["login", "login-demo", "prepare", "try-on"].includes(
    route.name,
  );
  if (route.name === "photos" && app.ready)
    return <ShoppingScreen route={route} navigate={go} back={back} />;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: palette.background,
        paddingTop: route.name === "photos" ? insets.top : 0,
      }}
    >
      {((!isAccount && !route.brandId) || !!app.error || !!app.notice) && (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
          style={{
            flexGrow: 0,
            flexShrink: 1,
            maxHeight: Math.max(100, Math.min(220, viewportHeight * 0.28)),
          }}
          contentContainerStyle={{ flexGrow: 0 }}
        >
          {!isAccount && !route.brandId && (
            <View
              style={{
                paddingHorizontal: Math.max(16, insets.left, insets.right),
                paddingVertical: 1.5,
                backgroundColor: palette.text,
                flexDirection: "row",
                gap: 6,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="info" size={12} color={palette.tint} />
              <Text
                style={{
                  color: palette.tint,
                  fontSize: 12,
                  lineHeight: 16,
                  textAlign: "center",
                  flexShrink: 1,
                }}
              >
                Independent stores · Separate baskets
              </Text>
            </View>
          )}
          {!!app.error && (
            <View
              accessibilityRole="alert"
              style={{
                paddingVertical: 12,
                paddingLeft: Math.max(16, insets.left),
                paddingRight: Math.max(16, insets.right),
                gap: 10,
                backgroundColor: palette.tint,
              }}
            >
              <Text style={{ color: palette.error }}>{app.error}</Text>
              <Button
                secondary
                label="Reload device data"
                onPress={() => {
                  void app.reload();
                }}
              />
            </View>
          )}
          {!!app.notice && (
            <View
              accessibilityLiveRegion="polite"
              style={{
                paddingLeft: Math.max(16, insets.left),
                paddingRight: Math.max(8, insets.right),
                paddingVertical: 4,
                backgroundColor: palette.tint,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <Icon name="check-circle" size={18} color={palette.accent} />
              <Text
                style={{
                  color: palette.text,
                  fontSize: 14,
                  lineHeight: 21,
                  flex: 1,
                }}
              >
                {app.notice}
              </Text>
              <IconButton
                name="x"
                label="Dismiss notification"
                onPress={app.clearNotice}
              />
            </View>
          )}
        </ScrollView>
      )}
      <View testID="screen-viewport" style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
      {!app.ready ? (
        <Screen>
          <Title>Opening your centre.</Title>
          {!app.error && <ActivityIndicator color={palette.accent} />}
          <Body>Loading your private shopping records from this device.</Body>
        </Screen>
      ) : isAccount ? (
        <AccountScreen
          route={route}
          navigate={go}
          back={back}
          onPhotoSaved={handleAccountPhotoSaved}
        />
      ) : route.name === "profile" || route.name === "settings" || route.name === "owner" ? (
        <SettingsScreen route={route} navigate={go} back={back} />
      ) : route.name === "style-analysis" ? (
        <StyleAnalysisScreen navigate={go} />
      ) : (
        <ShoppingScreen route={route} navigate={go} back={back} />
      )}
      </View>
    </View>
  );
}

function showsDock(route: Route) {
  return ![
    "login",
    "login-demo",
    "try-on",
    "photos",
    "checkout",
  ].includes(route.name) && !(route.name === "prepare" && route.productId);
}

// This layout belongs to the navigation container. Only its viewport transitions.
function DockLayout({ route, navigation, children }: React.PropsWithChildren<{
  route: Route;
  navigation: typeof navigationRef;
}>) {
  const app = useApp();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const { name: currentName, ...currentParams } = route;
  const brand = app.brands.find(b => b.id === route.brandId);
  const blurTarget = useRef<React.ComponentRef<typeof View>>(null);
  const Viewport = Platform.OS === "android" ? BlurTargetView : View;
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  function switchTab(name: BottomTabName) {
    const previewStore = app.sources?.some(source => source.key === route.brandId && source.preview);
    const { name: destination, ...params } = name === "home" && previewStore ? {name} : tabDestination(name, route);
    Keyboard.dismiss();
    if (
      destination === currentName &&
      JSON.stringify(params) === JSON.stringify(currentParams)
    )
      return;
    navigation.resetRoot({ index: 0, routes: [{ name: destination, params }] });
  }
  const openTryOn = () => {
    Keyboard.dismiss();
    if (route.name === "prepare") return;
    const { name, ...params } = tryOnDestination(route, app.brands);
    // This is an action, not a root-tab switch: Back returns to this screen.
    // Use the validated destination directly instead of inheriting stale scope.
    navigation.navigate(name, params);
  };
  const dockVisible = showsDock(route) && !keyboardVisible;
  const frame = bottomNavFrame(width, fontScale, insets);
  return (
    <View style={{ flex: 1 }}>
      <DockInset.Provider value={dockVisible ? frame.height + frame.bottom : 0}>
        <Viewport ref={blurTarget} style={{ flex: 1 }}>{children}</Viewport>
      </DockInset.Provider>
      {dockVisible && (
        <View testID="shell-bottom-navigation" pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <PaletteProvider palette={brand ? brandExperience(brand.id, app.theme).palette : undefined}>
            <NavBar
              blurTarget={blurTarget}
              route={route}
              bagQuantity={app.commerce.cart
                .filter(line => !route.brandId || route.brandId.startsWith("shop-") || line.brandId === route.brandId)
                .reduce((count, line) => count + line.quantity, 0)}
              onSelectTab={switchTab}
              onTryOn={openTryOn}
            />
          </PaletteProvider>
        </View>
      )}
    </View>
  );
}

function Navigator() {
  const app = useApp(),
    p = usePalette();
  const reducedMotion = useReducedMotion();
  const pendingLink = useRef<Route | null>(null);
  const [viewedRoute, setViewedRoute] = useState<Route | null>(null);

  useEffect(() => {
    const unsubscribe = listenForForegroundNotifications();

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = listenForTokenRefresh();

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    void initializePushNotifications().catch(error => {
      console.warn('Notification initialization failed:', error);
    });
  }, []);

  function trackScreen() {
    const screen = navigationRef.getCurrentRoute();
    if (screen) setViewedRoute(cleanRoute({ ...screen.params, name: screen.name }));
  }
  const viewedProduct = viewedRoute?.name === "product" ? app.products.find(item => item.id === viewedRoute.productId) : undefined;
  const viewedStore = viewedProduct?.brandId ?? (viewedRoute?.name === "brand" ? app.brands.find(store => store.id === viewedRoute.brandId)?.id : undefined);
  useEffect(() => {
    if (viewedStore && app.ready) void app.visit(viewedStore, viewedProduct?.id);
  }, [viewedStore, viewedProduct?.id, app.ready]);
    async function openLink(route: Route) {
      if (!navigationRef.isReady()) {
        pendingLink.current = route;
        return;
      }

      const { name, ...params } = route;

      if (name === "style-analysis") {
        try {
          const response = await apiFetch("/api/auth/me", {
            method: "GET",
            cache: "no-store",
          });

          if (response.status === 401) {
            navigationRef.navigate("login");
            return;
          }

          if (!response.ok) {
            Alert.alert(
              "Unable to verify account",
              "Please try again when you have an internet connection.",
            );
            return;
          }

          const account = parseProfileAccount(await response.json());

          if (!account) {
            Alert.alert(
              "Account verification failed",
              "Please sign in again to access Style Analysis.",
            );
            navigationRef.navigate("login");
            return;
          }

          await app.loadStylePreferences(account.id);
          
        } catch {
          Alert.alert(
            "Connection error",
            "We couldn't verify your account. Please try again.",
          );
          return;
        }
      }

      if (name === "photos" && route.productId) {
        navigationRef.navigate("product", {
          productId: route.productId,
          brandId: route.brandId,
        });
      }

      navigationRef.navigate(name, params);
    }
  useEffect(() => {
    let active = true;
    void Linking.getInitialURL().then((url) => {
      const route = url && parseLink(url);
      if (active && route) openLink(route);
    });
    const sub = Linking.addEventListener("url", ({ url }) => {
      const route = parseLink(url);
      if (route) openLink(route);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  const theme = app.theme === "dark" ? DarkTheme : DefaultTheme;
  return (
    <>
      <StatusBar style={app.theme === "dark" ? "light" : "dark"} />
      <NavigationContainer
        ref={navigationRef}
        theme={{
          ...theme,
          colors: {
            ...theme.colors,
            background: p.background,
            card: p.surface,
            text: p.text,
            primary: p.accent,
            border: p.line,
          },
        }}
        onStateChange={trackScreen}
        onReady={() => {
          trackScreen();
          if (pendingLink.current) {
            openLink(pendingLink.current);
            pendingLink.current = null;
          }
        }}
      >
        <DockLayout route={viewedRoute ?? { name: "login" }} navigation={navigationRef}>
        <Stack.Navigator
          initialRouteName="login"
          screenOptions={{
            headerStyle: { backgroundColor: p.surface },
            headerTintColor: p.text,
            headerTitleStyle: { fontWeight: "700", fontSize: 18 },
            headerTitleAlign: "left",
            headerShadowVisible: false,
            headerBackButtonDisplayMode: "minimal",
            contentStyle: { backgroundColor: p.background },
            animation: reducedMotion ? "none" : "fade_from_bottom",
          }}
        >
          {routeNames.map((name) => (
            <Stack.Screen
              key={name}
              name={name}
              component={Shell}
              options={{
                title: labels[name],
                animation: reducedMotion ? "none" : isRootTab(name) ? "fade" : "slide_from_right",
                headerShown: name !== "photos",
                headerBackVisible: false,
              }}
            />
          ))}
        </Stack.Navigator>
        </DockLayout>
      </NavigationContainer>
    </>
  );
}

class ErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            padding: 28,
            backgroundColor: palettes.light.background,
          }}
        >
          <Text style={{ fontSize: 24, color: palettes.light.text, marginBottom: 16 }}>
            Fashion Centre could not open.
          </Text>
          <Text style={{ color: palettes.light.muted }}>
            Close and reopen the app to reload your device data. Your saved
            records have not been cleared.
          </Text>
        </View>
      );
    return this.props.children;
  }
}

export default function App() {
  const [fontsReady, fontError] = useFonts({ [displayFont]: require("./assets/fonts/DMSerifText-Regular.ttf"),
    InterRegular: require("./assets/fonts/Inter-Regular.ttf"),
    InterMedium: require("./assets/fonts/Inter-Medium.ttf"),
    InterSemibold: require("./assets/fonts/Inter-Semibold.ttf"),
    InterBold: require("./assets/fonts/Inter-Bold.ttf") });

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <MotionProvider><AppProvider>
          <View style={{ flex: 1 }}>
            {(fontsReady || fontError) && <Navigator />}
            <LaunchReveal fontsReady={!!(fontsReady || fontError)} />
          </View>
        </AppProvider></MotionProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
