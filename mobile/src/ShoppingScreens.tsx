import {isLiveStore,storeCheckout} from "./core/storeCheckout";
import {apiFetch} from "./core/api";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text } from "./Typography";
import {
  Linking,
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  Image,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  defaultVariant,
  createOperationGate,
} from "./core/shopper";
import { useApp } from "./state";
import { ExperienceIntro } from "./Experience.tsx";
import { BrandMark } from "./BrandMark";
import { CommerceHome, StoreRail } from "./CommerceHome.tsx";
import { BrandStorefront } from "./BrandStorefront";
import { moods, moodProducts, type MoodId } from "./experience.ts";
import type { Route } from "./navigation";
import { money, selectProducts, type Product } from "./core/domain";
import {
  checkoutReady,
  resolveLine,
  totals,
  MAX_QUANTITY,
  type CartLine,
} from "./core/commerce";
import {
  Screen,
  Heading,
  Icon,
  Body,
  Button,
  Card,
  Field,
  Badge,
  Row,
  Choices,
  Photo,
  usePalette,
  Status,
  Title,
} from "./ui";
import {
  ProductGrid,
  ShoppingEmpty,
  ShoppingCard,
  ShoppingHeader,
  ShoppingLine,
  ShoppingNotice,
} from "./ShoppingComponents";
import { HomeProductCard } from "./CommerceHome.tsx";
type Props = { route: Route; navigate: (r: Route) => void; back: () => void };
import { FilterModal } from "./FilterModal";
import { homeCategories, homePrice } from "./commerceHome.ts";

export function HeaderBack({ onPress }: { onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go back"
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: 48,
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <Icon name="arrow-left" size={20} color={palette.text} />
    </Pressable>
  );
}

/** One line of small visual pills, with full-size touch targets and uncapped text. */
function CatalogueChoices({ label, value, options, onChange, showLabel = false }: {
  label: string;
  value: string;
  options: { label: string; value: string }[];
  onChange: (value: string) => void;
  showLabel?: boolean;
}) {
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const [availableWidth, setAvailableWidth] = useState(0);
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const positions = useRef<Record<string, number>>({});
  useEffect(() => {
    const x = positions.current[value];
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - 4), animated: false });
  }, [value, availableWidth]);
  return <View style={{ minWidth: 0, gap: 0 }}>
    {showLabel && <Text style={{ color: palette.muted, fontSize: 12, lineHeight: 18, fontWeight: "600" }}>{label}</Text>}
    <ScrollView
      ref={scroll}
      horizontal
      testID={`catalogue-${label.toLowerCase().replace(/ /g, "-")}-rail`}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      onLayout={({ nativeEvent }) => setAvailableWidth(nativeEvent.layout.width)}
      style={{ minWidth: 0, flexGrow: 0 }}
      contentContainerStyle={{ gap: 6, alignItems: "center", paddingRight: 4 }}
    >
      {options.map(option => {
        const selected = value === option.value;
        return <Pressable
          key={option.value}
          accessibilityRole="radio"
          accessibilityLabel={option.label}
          accessibilityState={{ checked: selected }}
          onLayout={({ nativeEvent }) => {
            const x = nativeEvent.layout.x;
            positions.current[option.value] = x;
            if (selected) scroll.current?.scrollTo({ x: Math.max(0, x - 4), animated: false });
          }}
          onPress={() => onChange(option.value)}
          style={({ pressed }) => ({ minHeight: 48, minWidth: 48, maxWidth: Math.max(48, availableWidth || width - 32), paddingVertical: 4, justifyContent: "center", opacity: pressed ? 0.7 : 1 })}
        >
          <View style={{ minHeight: 30, paddingHorizontal: 11, paddingVertical: 4, borderRadius: 24, borderWidth: 1, borderColor: selected ? palette.accent : palette.line, backgroundColor: selected ? palette.tint : palette.surface, justifyContent: "center" }}>
            <Text style={{ color: selected ? palette.accent : palette.text, fontSize: 13, lineHeight: 18, fontWeight: selected ? "600" : "400", flexShrink: 1 }}>{option.label}</Text>
          </View>
        </Pressable>;
      })}
    </ScrollView>
  </View>;
}
export function ShoppingScreen(props: Props) {
  if (props.route.name === "photos")
    return <CatalogueViewer key={props.route.productId} {...props} />;
  return <ShoppingPage key={[props.route.name, props.route.brandId, props.route.productId, props.route.orderId].join(":")} {...props} />;
}
const StoreCard = React.memo(function StoreCard({ brandId, navigate }: { brandId: string; navigate: (r: Route) => void }) {
  const a = useApp();
  const p = usePalette();
  const brand = a.brands.find(b => b.id === brandId);

  const following = !!brand && a.followed.includes(brand.id);

  const categories = useMemo(
    () => (brand ? [...new Set(brand.products.map(x => x.category).filter(Boolean))] : []),
    [brand]
  );

  // Limit to a reasonable number so the strip stays light
  const photos = useMemo(
    () => (brand ? brand.products.filter(x => !!x.image).slice(0, 12) : []),
    [brand]
  );

  if (!brand) return null;

  const open = () => navigate({ name: "brand", brandId: brand.id });

  return (
    <View style={{ borderRadius: 20, backgroundColor: p.tint, padding: 14, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <BrandMark id={brand.id} name={brand.name} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: "700" }}>{brand.name}</Text>
          <Text style={{ color: p.muted, fontSize: 12 }}>{brand.products.length} pieces</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${following ? "Unfollow" : "Follow"} ${brand.name}`}
          accessibilityState={{ selected: following }}
          onPress={() => { void a.toggleFollowed(brand.id); }}
          style={{
            minHeight: 36,
            paddingHorizontal: 14,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: p.accent,
            backgroundColor: following ? p.accent : p.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: following ? p.surface : p.accent, fontSize: 12, fontWeight: "700" }}>
            {following ? "✓ Following" : "+ Follow"}
          </Text>
        </Pressable>
      </View>

      {!!categories.length && (
        <Text numberOfLines={2} style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>{categories.join(", ")}</Text>
      )}

      {!!photos.length && (
        <FlatList
          horizontal
          data={photos}
          keyExtractor={item => item.id}
          showsHorizontalScrollIndicator={false}
          initialNumToRender={3}
          maxToRenderPerBatch={2}
          windowSize={3}
          removeClippedSubviews
          ItemSeparatorComponent={() => <View style={{ width: 10 }} />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View ${item.name}`}
              onPress={() => navigate({ name: "product", productId: item.id, brandId: brand.id })}
              style={{ width: 150, borderRadius: 14, overflow: "hidden", backgroundColor: p.surface }}
            >
              <Photo embedded uri={item.image} label={item.name} height={160} allowRetry={false} />
            </Pressable>
          )}
        />
      )}

      <Button label="Visit store" onPress={open} />
    </View>
  );
});
function CatalogueGrid({ products, navigate }: { products: Product[]; navigate: (r: Route) => void }) {
  const [width, setWidth] = useState(0);
  const gap = 10;
  const columns = width >= 600 ? 3 : 2;
  const cardWidth = Math.floor((width - gap * (columns - 1)) / columns);
  return (
    <View
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: 16 }}
    >
      {width > 0 && products.map(product => (
        <HomeProductCard key={product.id} product={product} cardWidth={cardWidth} navigate={navigate} />
      ))}
    </View>
  );
}
function ShoppingPage(props: Props) {
  const a = useApp();
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const content = useShoppingContent({ ...props, scrollTo: (y) => scroll.current?.scrollTo({ y, animated: false }) });
  // Home owns its virtualized list and pinned controls. Never nest that list in
  // Screen's vertical ScrollView; browse/detail routes keep their existing shell.
  if (content.type === CommerceHome) return content;
  
  const showDirectory = props.route.name === "stores";
  const loading = showDirectory ? a.directoryLoading : a.catalogueLoading;
  return <Screen scrollRef={scroll} contentContainerStyle={{ paddingTop: 6, gap: 8 }}>
    {loading && (
      <Card>
        <Row>
          <ActivityIndicator accessibilityLabel={showDirectory ? "Loading store directory" : "Loading catalogues"} />
          <Body>{showDirectory ? "Loading the store directory…" : "Loading your catalogues…"}</Body>
        </Row>
      </Card>
    )}
    {!!a.catalogueError && <Card><Status message={a.catalogueError} error /><Button label="Retry catalogues" onPress={() => { void a.reload(); }} /></Card>}
    {content}
  </Screen>;
}
function useShoppingContent({ route, navigate, back, scrollTo }: Props & { scrollTo?: (y: number) => void }) {
  const a = useApp();
  const palette = usePalette();
  const window = useWindowDimensions();
  const [showFilters, setShowFilters] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [mood, setMood] = useState<MoodId>("all");
  const [browseOnly, setBrowseOnly] = useState(false);
  const [currencyFilter, setCurrencyFilter] = useState("");
  const [priceCap, setPriceCap] = useState<{ amount: number; currency: string } | null>(null);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("All"),
    [store, setStore] = useState(""),
    [sort, setSort] = useState("featured"),
    [variantKey, setVariantKey] = useState(""),
    [filter, setFilter] = useState(route.name === "orders" ? route.brandId || "All" : "All"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [messageError, setMessageError] = useState(false);
  const [visibleCount, setVisibleCount] = useState(24);
  const submitting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const gate = useRef(createOperationGate());
  useFocusEffect(
    useCallback(() => {
      gate.current.focus();
      setBusy(submitting.current);
      return () => gate.current.blur();
    }, []),
  );
    const scoped = useMemo(
    () => a.products.filter((p) => !route.brandId || p.brandId === route.brandId),
    [a.products, route.brandId],
  );
  const categories = useMemo(() => homeCategories(scoped), [scoped]);
  const currencies = useMemo(
    () => [...new Set(scoped.flatMap((p) => p.variants.map((v) => v.currency)))].sort(),
    [scoped],
  );

  const product = a.products.find((p) => p.id === route.productId);
  const brand = a.brands.find((b) => b.id === route.brandId);

function bagOrdersSwitch() {
  const tabs = [
    { name: "cart" as const, label: "Bag" },
    { name: "orders" as const, label: "Orders" },
  ];
  return (
    <View
      testID="bag-orders-switch"
      accessibilityRole="tablist"
      accessibilityLabel="Bag and orders"
      style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: palette.line }}
    >
      {tabs.map((tab) => {
        const selected = route.name === tab.name;
        return (
          <Pressable
            key={tab.name}
            testID={`bag-section-${tab.name}`}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => {
              if (!selected) navigate({ name: tab.name, brandId: route.brandId });
            }}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 48,
              alignItems: "center",
              justifyContent: "center",
              borderBottomWidth: 2,
              borderBottomColor: selected ? palette.accent : "transparent",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text
              style={{
                color: selected ? palette.accent : palette.muted,
                fontSize: 14,
                fontWeight: "700",
              }}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
  function prices(lines: CartLine[]) {
    return totals(
      lines.flatMap((l) => {
        const { variant } = resolveLine(l, a.products);
        return variant
          ? [
              {
                price: variant.amount,
                currency: variant.currency,
                quantity: l.quantity,
              },
            ]
          : [];
      }),
    ).map((t) => (
      <Text key={t.currency} accessibilityRole="header" style={{ color: palette.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}>{money(t.amount, t.currency)}</Text>
    ));
  }
  function cartLine(l: CartLine, i: number, editable = true) {
    const { product: p, variant: v, available } = resolveLine(l, a.products);
    const name = p?.name || l.name || "Unavailable item";
    const details = [
      l.size,
      v ? Object.values(v.options).join(" / ") : "",
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <View
        key={l.productId + (l.variantKey || l.size) + i}
        style={{
          gap: 10,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: palette.line,
        }}
      >
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
          <View
            style={{
              width: 64,
              height: 80,
              borderRadius: 12,
              overflow: "hidden",
              backgroundColor: palette.tint,
            }}
          >
            {!!p?.image && (
              <Image
                source={{ uri: p.image }}
                accessibilityLabel={name}
                resizeMode="cover"
                style={{ width: "100%", height: "100%" }}
              />
            )}
          </View>

          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text
              numberOfLines={2}
              style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}
            >
              {name}
            </Text>
            {!!details && (
              <Text style={{ color: palette.muted, fontSize: 12 }}>
                {details}
              </Text>
            )}
            {v && (
              <Text style={{ color: palette.muted, fontSize: 12 }}>
                {money(v.amount, v.currency)} each
              </Text>
            )}
          </View>

          {editable && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${name} from cart`}
              onPress={() => {
                void a.dispatch({ type: "remove", ...l });
              }}
              style={({ pressed }) => ({
                minWidth: 48,
                minHeight: 48,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Icon name="x" size={18} color={palette.muted} />
            </Pressable>
          )}
        </View>

        {!available && (
          <Text style={{ color: palette.error, fontSize: 12, lineHeight: 17 }}>
            This selection is unavailable. Its store is disabled, the catalogue
            is unavailable, or the variant is no longer offered. Your selection
            is kept.
          </Text>
        )}

        {editable ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: palette.muted, fontSize: 12 }}>Quantity</Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                borderWidth: 1,
                borderColor: palette.line,
                borderRadius: 24,
                overflow: "hidden",
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Decrease quantity of ${name}`}
                disabled={l.quantity === 1}
                onPress={() => {
                  void a.dispatch({ type: "adjust", ...l, delta: -1 });
                }}
                style={({ pressed }) => ({
                  width: 44,
                  height: 40,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: l.quantity === 1 ? 0.35 : pressed ? 0.65 : 1,
                })}
              >
                <Text style={{ color: palette.text, fontSize: 18 }}>−</Text>
              </Pressable>
              <Text
                accessibilityLabel={`Quantity ${l.quantity}`}
                style={{
                  minWidth: 28,
                  color: palette.text,
                  fontSize: 14,
                  fontWeight: "600",
                  textAlign: "center",
                }}
              >
                {l.quantity}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Increase quantity of ${name}`}
                disabled={l.quantity >= MAX_QUANTITY}
                onPress={() => {
                  void a.dispatch({ type: "adjust", ...l, delta: 1 });
                }}
                style={({ pressed }) => ({
                  width: 44,
                  height: 40,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity:
                    l.quantity >= MAX_QUANTITY ? 0.35 : pressed ? 0.65 : 1,
                })}
              >
                <Text style={{ color: palette.text, fontSize: 18 }}>+</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Text style={{ color: palette.muted, fontSize: 12 }}>
            Quantity {l.quantity}
          </Text>
        )}
      </View>
    );
  }
  if (route.name === "stores")
    return (
      <>
        <ShoppingHeader
          eyebrow="Your centre, your choices"
          title="Manage stores"
          description="Add the fictional demo stores you want to explore."
        />
        <ShoppingNotice title="Demo catalogues only">
          Adding a store does not connect Shopify or authorize a merchant
          account.
        </ShoppingNotice>
        {!a.sources.length && !a.directoryLoading && (
          <ShoppingEmpty
            title="No demo stores loaded"
            description="The directory is not available yet. Try loading it again."
            action="Retry directory"
            onPress={() => {
              void a.reload();
            }}
          />
        )}
        {a.sources.map((s) => {
          const registration = a.registrations.find((r) => r.id === s.key);
          return (
            <Card key={s.key}>
              <Heading>{s.name}</Heading>
              <Badge>
                {registration
                  ? registration.enabled
                    ? "Enabled"
                    : "Disabled"
                  : "Not added"}
              </Badge>
              <Button
                secondary={!!registration?.enabled}
                label={
                  registration
                    ? registration.enabled
                      ? "Disable store"
                      : "Enable store"
                    : "Add demo store"
                }
                onPress={() => {
                  void (registration ? a.toggleStore(s.key) : a.onboard(s.key));
                }}
              />
              {a.brands.some((b) => b.id === s.key) && (
                <Button
                  secondary
                  label="Explore collection"
                  onPress={() => navigate({ name: "brand", brandId: s.key })}
                />
              )}
            </Card>
          );
        })}
        <Button
          secondary
          label="Brand-owner dashboard"
          onPress={() => navigate({ name: "owner" })}
        />
      </>
    );
  if (route.name === "brands")
    return (
      <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text accessibilityRole="header" style={{ fontSize: 14, fontWeight: "600", color: palette.text }}>{a.brands.length} demo stores</Text><Pressable accessibilityRole="button" accessibilityLabel="Manage demo stores" onPress={() => navigate({ name: "stores" })} style={{ minHeight: 48, paddingHorizontal: 8, justifyContent: "center" }}><Text style={{ fontSize: 12, color: palette.accent, fontWeight: "600" }}>Manage</Text></Pressable></View>
        <View style={{ gap: 12 }}>
          {a.brands.map(b => <StoreCard key={b.id} brandId={b.id} navigate={navigate} />)}
        </View>
        {!a.brands.length && !a.catalogueLoading && <ShoppingEmpty title="Find your first store" description="Add a demo store to bring its collection into your centre." action="Manage demo stores" onPress={() => navigate({ name: "stores" })} />}
        {/* {!!a.products.length && <><Text accessibilityRole="header" style={{ fontSize: 14, fontWeight: "600", color: palette.text, marginTop: 4 }}>From your stores</Text><CatalogueGrid products={a.products.slice(0, 8)} navigate={navigate} /></>}     */}
         </> 
    );
  if (route.name === "product") {
    if (!product)
      return (
        <>
          <ShoppingEmpty
            title={
              a.catalogueLoading ? "Loading this piece" : "Piece unavailable"
            }
            description="Enable its store or retry the catalogue. Saved and cart references are retained."
            action="Manage stores"
            onPress={() => navigate({ name: "stores" })}
          />
          <Button secondary label="Back" onPress={back} />
        </>
      );
    const v =
      product.variants.find((v) => v.key === variantKey) ||
      defaultVariant(product);
      const addToCart = () => {
  if (!v || submitting.current) return;
  const token = gate.current.capture();
  const existing = a.commerce.cart.find(l => l.productId === product.id && l.variantKey === v.key);
  if (existing && existing.quantity >= MAX_QUANTITY) {
    setMessageError(true);
    setMessage(`Not added. Maximum ${MAX_QUANTITY} of this variant per demo cart.`);
    return;
  }
  submitting.current = true;
  setBusy(true);
  setMessage("");
  void a.dispatch({ type: "add", product, variantKey: v.key })
    .then(ok => {
      if (!gate.current.permits(token)) return;
      setMessageError(!ok);
      setMessage(ok ? "Added to your local demo cart." : "Not added. Check the quantity limit or storage message.");
    })
    .catch(() => {
      if (!gate.current.permits(token)) return;
      setMessageError(true);
      setMessage("Not added. Check the storage message and retry.");
    })
    .finally(() => {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    });
};
    return (
      <>
        <View style={{ borderRadius: 24, overflow: "hidden", backgroundColor: palette.tint }}>
  <Photo key={product.image} uri={product.image} label={product.name}
    height={Math.min(620, Math.max(360, window.width * 1.35))} />
  <Pressable accessibilityRole="button" accessibilityLabel="Check this store catalogue" disabled={!product.image}
    onPress={() => navigate({ name: "photos", productId: product.id, brandId: product.brandId })}
    style={{ position: "absolute", right: 12, bottom: 12, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: palette.surface, flexDirection: "row", alignItems: "center", gap: 6 }}>
    <Icon name="image" size={16} color={palette.accent} />
    <Text style={{ color: palette.accent, fontSize: 12, fontWeight: "700" }}>Store catalogue</Text>
  </Pressable>
</View>

<View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingTop: 6 }}>
  <View style={{ flex: 1, gap: 2 }}>
    <Text accessibilityRole="header" style={{ color: palette.text, fontSize: 22, lineHeight: 28, fontWeight: "700" }}>{product.name}</Text>
    <Text style={{ color: palette.muted, fontSize: 13 }}>{product.category} · Demo piece</Text>
  </View>
  <Text style={{ color: palette.text, fontSize: 20, lineHeight: 28, fontWeight: "800" }}>
    {v ? money(v.amount, v.currency) : ""}
  </Text>
</View>

<Text style={{ color: palette.muted, fontSize: 12, fontWeight: "600" }}>Choose a size</Text>
<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
  {product.variants.map(item => {
    const selected = item.key === v?.key;
    return (
      <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ checked: selected }}
        onPress={() => setVariantKey(item.key)}
        style={{ minWidth: 48, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: selected ? 2 : 1, borderColor: selected ? palette.accent : palette.line, backgroundColor: selected ? palette.tint : palette.surface, alignItems: "center", justifyContent: "center", opacity: item.available ? 1 : .4 }}>
        <Text style={{ color: selected ? palette.accent : palette.text, fontSize: 13, fontWeight: "700" }}>
          {Object.values(item.options).join(" / ") || item.title}
        </Text>
      </Pressable>
    );
  })}
</View>

{/* 1. Main action */}
<Pressable accessibilityRole="button" accessibilityLabel="Try it on" disabled={!product.image}
  onPress={() => navigate({ name: "try-on", productId: product.id, brandId: product.brandId })}
  style={{ height: 56, borderRadius: 28, backgroundColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: product.image ? 1 : .5 }}>
  <Icon name="camera" size={20} color={palette.onAccent} />
  <Text style={{ color: palette.onAccent, fontSize: 16, fontWeight: "800" }}>Try it on</Text>
</Pressable>

{/* 2. Second action */}
<Pressable accessibilityRole="button" accessibilityLabel="Add to cart" disabled={!v?.available || busy} onPress={addToCart}
  style={{ height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: palette.accent, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: !v?.available || busy ? .5 : 1 }}>
  <Icon name="shopping-bag" size={17} color={palette.accent} />
  <Text style={{ color: palette.accent, fontSize: 14, fontWeight: "700" }}>
    {busy ? "Adding…" : v && !v.available ? "Unavailable" : "Add to cart"}
  </Text>
</Pressable>
<Status message={message} error={messageError} />

{/* 3. Small links */}
<View style={{ flexDirection: "row", justifyContent: "space-between" }}>
  {([
    { label: "Add my photo", route: "prepare" },
    { label: "View cart →", route: "cart" },
  ] as const).map(link => (
    <Pressable key={link.route} accessibilityRole="button" accessibilityLabel={link.label}
      onPress={() => navigate({ name: link.route, productId: product.id, brandId: product.brandId })}
      style={{ minHeight: 44, justifyContent: "center" }}>
      <Text style={{ color: palette.accent, fontSize: 13, fontWeight: "700" }}>{link.label}</Text>
    </Pressable>
  ))}
</View>
        {!!product.description && (
          <Card>
            <Heading>About this piece</Heading>
            <Body>{product.description}</Body>
          </Card>
        )}
        <Button
          secondary
          icon="arrow-left"
          label={product.brandName}
          onPress={() => navigate({ name: "brand", brandId: product.brandId })}
        />
        {product.moreVariants && (
          <Body>More variants exist outside this preview.</Body>
        )}
        {scoped.some((piece) => piece.id !== product.id) && <View style={{ gap: 16, paddingVertical: 16 }}>
          <ShoppingHeader eyebrow="KEEP EXPLORING" title="Another point of view." description="More pieces from this demo collection." />
<CatalogueGrid products={scoped.filter((piece) => piece.id !== product.id).slice(0, 4)} navigate={navigate} />
          </View>}
        <ShoppingNotice title="A fictional demo collection">
          This is a product photo, not a try-on result. Availability is
          fictional and demo orders stay on this device.
        </ShoppingNotice>
      </>
    );
  }
if (route.name === "cart") {
  const lines = a.commerce.cart.filter(
    (l) => !route.brandId || l.brandId === route.brandId,
  );
  const groups = [...new Set(lines.map((l) => l.brandId || "legacy"))];
  const count = lines.reduce((n, line) => n + line.quantity, 0);
  return (
    <>
      {bagOrdersSwitch()}
      <View style={{ gap: 4, paddingTop: 8 }}>
        <Title>Your bag</Title>
        <Body>
          {count} {count === 1 ? "piece" : "pieces"}. Each store has its own checkout.
        </Body>
      </View>

      {!lines.length && (
        <ShoppingEmpty
          compact
          title="Your bag is empty"
          description="Find a piece you love and add it here."
          action="Discover pieces"
          onPress={() =>
            navigate({
              name: route.brandId ? "brand" : "home",
              brandId: route.brandId,
            })
          }
        />
      )}

      {groups.map((id) => {
        const group = lines.filter((l) => (l.brandId || "legacy") === id);
        const ready = checkoutReady(group, a.products);
        return (
          <Card key={id}>
            <Heading>{group[0].brandName || "Unavailable store"}</Heading>
            {group.map((l, i) => cartLine(l, i))}
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Body>Subtotal</Body>
              {prices(group)}
            </View>
            {!ready && (
              <Body>
                Checkout needs every item available in one currency. Remove
                unavailable items or retry the store.
              </Body>
            )}
            <Button
              label={isLiveStore(id) ? "Review basket" : "Review demo checkout"}
              disabled={!ready}
              onPress={() => navigate({ name: "checkout", brandId: id })}
            />
          </Card>
        );
      })}

      {!!lines.length && (
        <Body>
          Merchants set payment methods, delivery and final charges at checkout.
        </Body>
      )}
    </>
  );
}
  if (route.name === "checkout") {
    const lines = a.commerce.cart.filter((l) => l.brandId === route.brandId);
    const ready = checkoutReady(lines, a.products);
    const live = isLiveStore(route.brandId);
    async function complete() {
      if (!ready || submitting.current || !route.brandId) return;
      if (live) {
        submitting.current = true;
        setBusy(true);
        setMessage("");
        try {
          await Linking.openURL(await storeCheckout(apiFetch, route.brandId, lines));
        } catch {
          setMessageError(true);
          setMessage("Couldn’t open checkout. Your basket is saved.");
        } finally {
          submitting.current = false;
          setBusy(false);
        }
        return;
      }
      const token = gate.current.capture();
      submitting.current = true;
      setBusy(true);
      setMessage("");
      setMessageError(true);
      try {
        const id = `DEMO-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
        const ok = await a.dispatch({
          type: "checkout",
          brandId: route.brandId,
          catalogue: a.products,
          id,
          date: new Date().toISOString(),
        });
        if (!gate.current.permits(token)) return;
        if (ok) navigate({ name: "order", orderId: id, brandId: route.brandId });
        else
          setMessage("Order could not be recorded. Check the storage message and retry.");
      } catch {
        if (gate.current.permits(token))
          setMessage("Order could not be recorded. Your cart is retained.");
      } finally {
        submitting.current = false;
        if (mounted.current) setBusy(false);
      }
    }
    const count = lines.reduce((n, l) => n + l.quantity, 0);
    return (
      <>
        <View style={{ gap: 4, paddingTop: 8 }}>
          <Title>{live ? "Store checkout" : "Review your order"}</Title>
          <Body>
            {lines[0]?.brandName || "Your store"} · {count}{" "}
            {count === 1 ? "piece" : "pieces"}
          </Body>
        </View>

        {lines.length ? (
          <Card>
            {lines.map((l, i) => cartLine(l, i, false))}
          </Card>
        ) : (
          <ShoppingEmpty
            compact
            title="Nothing to review"
            description="Your selection may have changed. Return to your bag to continue."
          />
        )}

        <Card>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Body>{live ? "Basket subtotal" : "Order total"}</Body>
            {prices(lines)}
          </View>

          <Body>
            {live
              ? "Your merchant calculates delivery and collects payment securely on Shopify."
              : "Creates a record on this device only. No payment is taken, and no request is sent to a merchant."}
          </Body>

          {!ready && (
            <Body>
              Checkout needs every item available from this store in one
              currency. Return to your bag to fix it.
            </Body>
          )}

          <Status message={message} error={messageError} />

          <Button
            label={
              live
                ? "Continue to store checkout"
                : busy
                  ? "Recording…"
                  : "Place demo order"
            }
            busy={busy}
            disabled={!ready || busy}
            onPress={() => {
              void complete();
            }}
          />
          <Button
            secondary
            label="Return to bag"
            disabled={busy}
            onPress={() => navigate({ name: "cart", brandId: route.brandId })}
          />
        </Card>
      </>
    );
  }
  if (route.name === "orders" || route.name === "order") {
    const orders = a.commerce.orders;
    const order = a.commerce.orders.find((o) => o.id === route.orderId);
    if (route.name === "order")
      return (
        <>
          <View style={{ gap: 4, paddingTop: 8 }}>
            <Title>{order ? "Order recorded" : "Order not found"}</Title>
            <Body>
              {order
                ? "A demo record on this device. No payment, merchant order, shipment or tracking."
                : "It may not be stored on this device."}
            </Body>
          </View>

          {!order && (
            <ShoppingEmpty
              compact
              title="This record is unavailable"
              description="Your other local demo orders are still available below."
            />
          )}

          {order && (
            <>
              <Card>
                <Body>
                  {order.legacy ? "Earlier demo snapshot" : "Demo order"} ·{" "}
                  {order.status}
                </Body>
                <Heading>{order.brandName || order.brandId}</Heading>
                <Body>{new Date(order.date).toLocaleString()}</Body>
                <Body>Order {order.id}</Body>
              </Card>

              <Card>
                {order.lines.map((l, i) => (
                  <View
                    key={i}
                    style={{
                      flexDirection: "row",
                      gap: 12,
                      alignItems: "center",
                      paddingVertical: 12,
                      borderBottomWidth: i < order.lines.length - 1 ? 1 : 0,
                      borderBottomColor: palette.line,
                    }}
                  >
                    <View
                      style={{
                        width: 56,
                        height: 70,
                        borderRadius: 12,
                        overflow: "hidden",
                        backgroundColor: palette.tint,
                      }}
                    >
                      {!order.legacy && !!l.image && (
                        <Image
                          source={{ uri: l.image }}
                          accessibilityLabel={l.name}
                          resizeMode="cover"
                          style={{ width: "100%", height: "100%" }}
                        />
                      )}
                    </View>

                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text
                        numberOfLines={2}
                        style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}
                      >
                        {l.name}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 12 }}>
                        {l.size} · {l.quantity}{" "}
                        {l.quantity === 1 ? "piece" : "pieces"}
                        {l.color ? ` · ${l.color}` : ""}
                      </Text>
                    </View>

                    <Text style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}>
                      {money(l.price * l.quantity, l.currency)}
                    </Text>
                  </View>
                ))}
              </Card>

              <Card>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Body>Recorded total</Body>
                  {totals(order.lines).map((t) => (
                    <Heading key={t.currency}>{money(t.amount, t.currency)}</Heading>
                  ))}
                </View>
              </Card>
            </>
          )}

          <Button
            secondary
            label="View demo orders"
            onPress={() => navigate({ name: "orders", brandId: route.brandId })}
          />
        </>
      );
const visibleOrders = orders.filter(
  (o) => filter === "All" || o.brandId === filter,
);
return (
  <>
    {bagOrdersSwitch()}
    <View style={{ gap: 4, paddingTop: 8 }}>
      <Title>Your orders</Title>
      <Body>
        Demo orders saved on this device. No real purchases.
      </Body>
    </View>

    {orders.length > 1 && (
      <CatalogueChoices
        label="Filter by store"
        value={filter}
        onChange={setFilter}
        options={[
          { label: "All stores", value: "All" },
          ...[
            ...new Set([
              ...(route.brandId ? [route.brandId] : []),
              ...orders.map((o) => o.brandId),
            ]),
          ].map((id) => ({
            value: id,
            label:
              orders.find((o) => o.brandId === id)?.brandName ||
              a.brands.find((item) => item.id === id)?.name ||
              id,
          })),
        ]}
      />
    )}

    {visibleOrders.map((o) => (
      <Card key={o.id}>
        <Body>
          {o.legacy ? "Earlier demo" : "Demo order"} ·{" "}
          {new Date(o.date).toLocaleDateString()}
        </Body>
        <Heading>{o.brandName || o.brandId}</Heading>
        <Body>
          {o.lines.reduce((n, l) => n + l.quantity, 0)} pieces
        </Body>
        {totals(o.lines).map((t) => (
          <Heading key={t.currency}>{money(t.amount, t.currency)}</Heading>
        ))}
        <Button
          secondary
          label="View order"
          onPress={() =>
            navigate({ name: "order", orderId: o.id, brandId: route.brandId })
          }
        />
      </Card>
    ))}

    {!visibleOrders.length && (
      <ShoppingEmpty
        compact
        title={orders.length ? "No orders for this store" : "No orders yet"}
        description="Your recorded demo checkouts will appear here."
        action="Discover pieces"
        onPress={() =>
          navigate({
            name: route.brandId ? "brand" : "home",
            brandId: route.brandId,
          })
        }
      />
    )}

    {a.commerce.legacySamples.length > 0 && (
      <Body>
        {a.commerce.legacySamples.length} earlier seeded examples are kept in
        the backup archive and not shown here.
      </Body>
    )}
  </>
);
  }
  if (route.name === "brand" && !brand && !a.catalogueLoading) {
    return (
      <ShoppingEmpty
        title="Store unavailable"
        description="This store may be disabled or its catalogue could not load. Your cart references are retained."
        action="Manage stores"
        onPress={() => navigate({ name: "stores" })}
      />
    );
  }
  if (route.name === "brand" && brand) return <BrandStorefront brand={brand} navigate={navigate} scrollTo={scrollTo} />;
  if (route.name === "home" && !browseOnly) return <CommerceHome navigate={navigate} onBrowse={(selection = {}) => {
    setQuery(selection.query || ""); setCategory(selection.category || "All"); setStore(selection.store || ""); setSort(selection.sort || "featured"); setMood("all"); setCurrencyFilter(selection.currency || "");
    setPriceCap(typeof selection.maxPrice === "number" && Number.isFinite(selection.maxPrice) && selection.currency ? { amount: selection.maxPrice, currency: selection.currency } : null);
    setShowFilters(!!selection.showFilters); setShowSearch(!!selection.query);
    setBrowseOnly(true); scrollTo?.(0);
  }}><ExperienceIntro compact navigate={navigate} mood={mood} onMood={setMood} onBrowse={() => { setQuery(""); setCategory("All"); setStore(""); setCurrencyFilter(""); setPriceCap(null); setSort("featured"); setShowFilters(false); setShowSearch(false); setBrowseOnly(true); scrollTo?.(0); }} /></CommerceHome>;
  const list = selectProducts(route.name === "home" ? moodProducts(scoped, mood) : scoped, store, query, category).filter(
    (p) => (!currencyFilter || p.variants.some(v => v.available && v.currency === currencyFilter)) && (!priceCap || p.variants.some(v => v.available && v.currency === priceCap.currency && v.amount <= priceCap.amount)),
  );
  if (sort === "name")
    list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "newest")
    list.sort(
      (a, b) =>
        (Date.parse(b.createdAt || "") || 0) -
        (Date.parse(a.createdAt || "") || 0),
    );
  if (sort === "price") {
    const firstPrice = (p: Product) => p.variants.filter(v => v.available && (!currencyFilter || v.currency === currencyFilter)).sort((a, b) => a.currency.localeCompare(b.currency) || a.amount - b.amount)[0];
    list.sort((a, b) => {
      const av = firstPrice(a), bv = firstPrice(b);
      return (av?.currency || "ZZZ").localeCompare(bv?.currency || "ZZZ") || (av?.amount ?? Infinity) - (bv?.amount ?? Infinity);
    });
  }

  const catalogueTitle = brand?.name || (query ? "Search results" : category !== "All" ? category : priceCap ? `Picks up to ${money(priceCap.amount, priceCap.currency)}` : mood === "all" ? "Explore all styles" : `${moods.find(item => item.id === mood)?.label}`);
  const catalogueDescription = `${list.length} demo ${list.length === 1 ? "piece" : "pieces"}${query ? ` matching “${query}”` : " to discover"}${currencyFilter ? ` · ${currencyFilter}` : ""}.`;
  const hasFilters = !!(query || category !== "All" || store || sort !== "featured" || mood !== "all" || priceCap || currencyFilter);
  const sortLabels: Record<string, string> = { name: "Name A–Z", price: "Price ↑ · by currency", newest: "Newest" };
  const activeSummary = [
    query ? `Search: “${query}”` : "",
    category !== "All" ? category : "",
    store ? a.brands.find(item => item.id === store)?.name || store : "",
    sort !== "featured" ? sortLabels[sort] || sort : "",
    mood !== "all" ? moods.find(item => item.id === mood)?.label || mood : "",
    currencyFilter,
    priceCap ? `Up to ${money(priceCap.amount, priceCap.currency)}` : "",
  ].filter(Boolean);
  const activeOptions = activeSummary.length;
  // const currencies = [...new Set(scoped.flatMap(p => p.variants.map(v => v.currency)))].sort();
  function clearFilters() {
    setQuery(""); setMood("all"); setPriceCap(null); setCurrencyFilter(""); setCategory("All"); setStore(""); setSort("featured");
  }
  return (
    <>
      <View testID="catalogue-controls" style={{ gap: 2 }}>
        <View testID="catalogue-header" style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48 }}>
          {route.name === "home" && browseOnly && <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to home"
            onPress={() => { setBrowseOnly(false); clearFilters(); setShowFilters(false); setShowSearch(false); scrollTo?.(0); }}
            style={({ pressed }) => ({ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? .65 : 1 })}
          ><Icon name="arrow-left" size={18} color={palette.accent} /></Pressable>}

          <View style={{ flex: 1, minWidth: 0 }}>
  <Text testID="catalogue-title" accessibilityRole="header" numberOfLines={1}
    style={{ color: palette.text, fontSize: 18, lineHeight: 28, fontWeight: "700" }}>{catalogueTitle}</Text>
  <Text testID="catalogue-count" style={{ color: palette.muted, fontSize: 12, lineHeight: 17 }}>
    {list.length} {list.length === 1 ? "piece" : "pieces"} · Demo{currencyFilter ? ` · ${currencyFilter}` : ""}
  </Text>
</View>
          <Pressable
            testID="catalogue-search-toggle"
            accessibilityRole="button"
            accessibilityLabel={showSearch ? "Hide catalogue search" : "Search catalogue"}
            accessibilityHint="Show or hide search without clearing the current query."
            accessibilityState={{ expanded: showSearch }}
            onPress={() => setShowSearch(value => !value)}
            style={({ pressed }) => ({ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? .65 : 1 })}
          ><Icon name="search" size={19} color={palette.accent} /></Pressable>
        </View>
        {showSearch && <View testID="catalogue-search-row" style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Field
              testID="catalogue-search-input"
              label="Search catalogue"
              compact
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder="Search styles…"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={{ minHeight: 45, fontSize: 13, lineHeight: 18, paddingVertical: 5 }}
            />
          </View>
          {!!query && <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear catalogue search"
            onPress={() => setQuery("")}
            style={({ pressed }) => ({ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? .65 : 1 })}
          ><Icon name="x" size={18} color={palette.accent} /></Pressable>}
        </View>}
        <View testID="catalogue-category-filter-row" style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingTop: 6, paddingBottom: 4 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
          <ScrollView horizontal testID="catalogue-category-rail" accessibilityLabel="Category"
            showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            style={{ minWidth: 0, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            {[{ key: "All", label: "Shop all", image: "" },
              ...categories.map(g => ({ key: g.category, label: g.category, image: g.image }))].map(item => {
              const selected = category === item.key;
              return (
                <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label}
                  accessibilityState={{ selected }} onPress={() => setCategory(item.key)}
                  style={{ width: 80, alignItems: "center", gap: 6 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: item.key === "All" ? palette.accent : palette.surface, borderWidth: selected ? 3 : 1, borderColor: selected ? palette.accent : palette.line }}>
                    {item.image
                      ? <Photo embedded uri={item.image} label={item.label} height={64} allowRetry={false} />
                      : <Icon name="grid" size={24} color={item.key === "All" ? palette.onAccent : palette.accent} />}
                  </View>
                  <Text numberOfLines={2} style={{ color: selected ? palette.accent : palette.text, fontSize: 10, lineHeight: 14, fontWeight: selected ? "700" : "500", textAlign: "center" }}>{item.label}</Text>
                </Pressable>
              );
            })}
                   </ScrollView>
          </View>
          <Pressable
            testID="catalogue-filter-toggle"
            accessibilityRole="button"
            accessibilityLabel="Filters & sort"
            accessibilityState={{ expanded: showFilters }}
            accessibilityValue={{ text: `${activeOptions} active` }}
            onPress={() => setShowFilters(true)}
            style={({ pressed }) => ({ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? .65 : 1 })}
          ><Icon name="sliders" size={19} color={palette.accent} /></Pressable>
        </View>
        {hasFilters && <Pressable
          testID="catalogue-active-filters"
          accessibilityRole="button"
          accessibilityLabel="Clear filters"
          onPress={clearFilters}
          style={({ pressed }) => ({ minHeight: 48, justifyContent: "center", opacity: pressed ? .65 : 1 })}
        ><Text style={{ color: palette.accent, fontSize: 12, fontWeight: "600" }}>
          {activeSummary.join(" · ")} · Clear filters
        </Text></Pressable>}
        <FilterModal
          visible={showFilters}
          brandId={route.brandId}
          initial={{ category, store, sort, currency: currencyFilter }}
          onClose={() => setShowFilters(false)}
          onApply={next => {
            setCategory(next.category || "All");
            setStore(next.store || "");
            setSort(next.sort || "featured");
            setCurrencyFilter(next.currency || "");
            if (priceCap && next.currency !== priceCap.currency) setPriceCap(null);
          }}
        />
      </View>
{/* <CatalogueGrid products={list} navigate={navigate} /> */}
<CatalogueGrid products={list.slice(0, visibleCount)} navigate={navigate} />
{list.length > visibleCount && (
  <Button
    secondary
    label="Show more"
    onPress={() => setVisibleCount((n) => n + 24)}
  />
)}
      {!list.length && !a.catalogueLoading && (
        <ShoppingEmpty
          title={a.registrations.some((s) => s.enabled) ? "No matching pieces" : "Your centre starts here"}
          description="Choose a demo store or adjust your filters to explore its collection."
          action="Manage demo stores"
          onPress={() => navigate({ name: "stores" })}
        />
      )}
      {a.brands.some((b) => b.more) && (
        <Body>
          Bounded preview: up to 48 products per store. Additional products may
          exist.
        </Body>
      )}
      <Body>
        Public fictional catalogues. No real purchases. Saved-photo try-on
        requires configured backend services.
      </Body>
    </>
  );
}

/** Native full-screen vertical paging. The photo identity survives viewport changes. */
function CatalogueViewer({ route, navigate, back }: Props) {
  const close = () =>
    route.productId
      ? navigate({
          name: "product",
          productId: route.productId,
          brandId: route.brandId,
        })
      : back();
  const a = useApp(),
    palette = usePalette(),
    insets = useSafeAreaInsets(),
    window = useWindowDimensions();
  const initial = a.products.find((p) => p.id === route.productId);
  const photos = a.products.filter(
    (p) => p.brandId === (initial?.brandId || route.brandId) && !!p.image,
  );
  const [selectedId, setSelectedId] = useState(route.productId);
  const [height, setHeight] = useState(window.height);
  const list = useRef<FlatList<Product>>(null);
  const index = Math.max(
    0,
    photos.findIndex((p) => p.id === selectedId),
  );
  const selected = photos[index];
  const selectedIndex = useRef(index);
  selectedIndex.current = index;
  const photoIds = photos.map((p) => p.id).join("|");
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      list.current?.scrollToOffset({
        offset: selectedIndex.current * height,
        animated: false,
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [height, window.width, photoIds]);
  function move(next: number) {
    const i = Math.max(0, Math.min(photos.length - 1, next));
    if (photos[i]) {
      setSelectedId(photos[i].id);
      selectedIndex.current = i;
      list.current?.scrollToOffset({ offset: i * height, animated: false });
    }
  }
  return (
    <View style={{ flex: 1, backgroundColor: palette.background }}>
      <View
        style={{
          paddingTop: insets.top + 8,
          paddingBottom: 8,
          paddingLeft: Math.max(16, insets.left),
          paddingRight: Math.max(16, insets.right),
          borderBottomWidth: 1,
          borderBottomColor: palette.line,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
<Pressable
  accessibilityRole="button"
  accessibilityLabel="Close catalogue photos"
  onPress={close}
  style={({ pressed }) => ({
    width: 48, height: 48, borderRadius: 24,
    alignItems: "center", justifyContent: "center", opacity: pressed ? 0.65 : 1,
  })}
>
  <Icon name="x" size={20} color={palette.muted} />
</Pressable>
          <Text
            accessibilityLiveRegion="polite"
            style={{
              color: palette.muted,
              fontSize: 14,
              lineHeight: 20,
              flexShrink: 1,
            }}
          >
            {selected ? `${index + 1} of ${photos.length}` : "Catalogue photos"}
          </Text>
        </View>
      </View>
      {!!photos.length && (
        <View
          style={{ flex: 1, minHeight: 0 }}
          onLayout={(e) => setHeight(Math.max(1, e.nativeEvent.layout.height))}
        >
          <FlatList
            ref={list}
            data={photos}
            keyExtractor={(p) => p.id}
            style={{ flex: 1 }}
            pagingEnabled
            showsVerticalScrollIndicator={false}
            initialScrollIndex={Math.max(
              0,
              photos.findIndex((p) => p.id === route.productId),
            )}
            getItemLayout={(_, i) => ({
              length: height,
              offset: height * i,
              index: i,
            })}
            extraData={height}
            windowSize={3}
            initialNumToRender={2}
            maxToRenderPerBatch={3}
            onMomentumScrollEnd={(e) => {
              const i = Math.max(
                0,
                Math.min(
                  photos.length - 1,
                  Math.round(e.nativeEvent.contentOffset.y / height),
                ),
              );
              if (photos[i]) setSelectedId(photos[i].id);
            }}
            onScrollToIndexFailed={({ index: i }) =>
              list.current?.scrollToOffset({
                offset: i * height,
                animated: false,
              })
            }
renderItem={({ item }) => (
  <View style={{ width: window.width, height, overflow: "hidden" }}>
    <Image
      source={{ uri: item.image }}
      accessibilityLabel={item.name}
      resizeMode="cover"
      fadeDuration={0}
      style={{ width: "100%", height: "100%" }}
    />
  </View>
)}
          />
        </View>
      )}
      {!photos.length && (
        <ScrollView
          style={{ height: 230 + insets.bottom, flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            paddingTop: 24,
            paddingLeft: Math.max(24, insets.left),
            paddingRight: Math.max(24, insets.right),
            paddingBottom: insets.bottom + 18,
            gap: 16,
          }}
        >
          {a.catalogueLoading ? (
            <>
              <ActivityIndicator accessibilityLabel="Loading catalogue photos" />
              <Body>Loading catalogue photos…</Body>
            </>
          ) : (
            <ShoppingEmpty
              title="No catalogue photo available"
              description="The store may be disabled or its catalogue unavailable."
            />
          )}
          <Status message={a.catalogueError} error />
          <Button
            label="Retry catalogue"
            onPress={() => {
              void a.reload();
            }}
          />
        </ScrollView>
      )}
      {selected && (
        <ScrollView
          style={{
            flexGrow: 0,
            flexShrink: 1,
            maxHeight: window.height * 0.44,
            borderTopWidth: 1,
            borderTopColor: palette.line,
          }}
          contentContainerStyle={{
            padding: 12,
            paddingLeft: Math.max(16, insets.left),
            paddingRight: Math.max(16, insets.right),
            paddingBottom: insets.bottom + 12,
            gap: 10,
          }}
        >
          <View style={{ gap: 4 }}>
            <Heading>{selected.name}</Heading>
            <Body>{selected.brandName}</Body>
          </View>

          <Body>
            Catalogue photo · Not a try-on result. Swipe up or down to explore.
          </Body>
        </ScrollView>
      )}
    </View>
  );
}
