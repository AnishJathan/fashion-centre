
import React, { useState } from "react";
import { Text, TextInput, displayFont } from "./Typography";
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { useApp } from "./state";
import { brandExperience, brandProducts, type BrandSort } from "./brandExperience";
import { type Brand, type Product } from "./core/domain";
import type { Route } from "./navigation";
import { ProductGrid, ShoppingEmpty } from "./ShoppingComponents";
import { Icon, usePalette } from "./ui";

type Props = {
  brand: Brand;
  navigate: (route: Route) => void;
  scrollTo?: (y: number) => void;
};

export function BrandStorefront({ brand, navigate, scrollTo }: Props) {
  const app = useApp();
  const p = usePalette();
  const window = useWindowDimensions();

  const identity = brandExperience(brand.id, app.theme);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<BrandSort>("featured");
  const [showSort, setShowSort] = useState(false);
  const [tryOnOnly, setTryOnOnly] = useState(false);

  const scoped = brandProducts(app.products, brand.id);
  const categories = ["All", ...new Set(scoped.map(piece => piece.category).filter(Boolean))];
  const list = brandProducts(app.products, brand.id, query, category, sort, tryOnOnly);
  const following = app.followed.includes(brand.id);
  const fontFamily = identity.serif ? displayFont : undefined;

  function reset() {
    setQuery("");
    setCategory("All");
    setSort("featured");
    setTryOnOnly(false);
  }

  function open(piece: Product) {
    navigate({ name: "product", productId: piece.id, brandId: brand.id });
  }

  function tryOn(piece: Product) {
    navigate({ name: "try-on", productId: piece.id, brandId: brand.id });
  }

  const target = {
    minHeight: 48,
    minWidth: 48,
    justifyContent: "center" as const,
  };

  return (
    <View testID="compact-storefront" style={{ gap: 8 }}>
      <Text
      accessibilityRole="header"
      style={{
        color: p.text,
        fontSize: 16,
        lineHeight: 22,
        fontWeight: "700",
      }}
    >
      Shop the collection
    </Text>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Browse all stores"
          onPress={() => navigate({ name: "brands" })}
          style={{
            width: 48,
            height: 48,
            minHeight: 48,
            borderRadius: 24,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: p.surface,
            borderWidth: 1,
            borderColor: p.line,
          }}
        >
          <Icon name="grid" size={17} color={p.accent} />
        </Pressable>

        <View
          style={{
            flex: 1,
            minWidth: 0,
            height: 48,
            flexDirection: "row",
            alignItems: "center",
            paddingLeft: 14,
            paddingRight: 4,
            borderRadius: 24,
            borderWidth: 1,
            borderColor: p.line,
            backgroundColor: p.surface,
          }}
        >
          <Icon name="search" size={16} color={p.muted} />
          <TextInput
            accessibilityLabel={`Search ${brand.name}`}
            value={query}
            onChangeText={setQuery}
            placeholder="Search pieces..."
            placeholderTextColor={p.muted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => setQuery(query.trim())}
            style={{
              color: p.text,
              flex: 1,
              minWidth: 0,
              minHeight: 44,
              height: 46,
              fontSize: 12,
              lineHeight: 17,
              paddingHorizontal: 8,
              paddingVertical: 0,
            }}
          />
          {!!query && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear store search"
              onPress={() => setQuery("")}
              style={{
                width: 40,
                height: 46,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Icon name="x" color={p.muted} size={16} />
            </Pressable>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sort store collection"
          accessibilityState={{ expanded: showSort }}
          onPress={() => setShowSort(value => !value)}
          style={{
            width: 48,
            height: 48,
            minHeight: 48,
            borderRadius: 24,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: showSort ? p.accent : p.surface,
            borderWidth: 1,
            borderColor: showSort ? p.accent : p.line,
          }}
        >
          <Icon
            name="sliders"
            size={17}
            color={showSort ? p.onAccent : p.accent}
          />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={following ? `Unfollow ${brand.name}` : `Follow ${brand.name}`}
          accessibilityState={{ selected: following }}
          onPress={() => app.toggleFollowed(brand.id)}
          style={{
            width: 48,
            height: 48,
            minHeight: 48,
            borderRadius: 24,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: following ? p.accent : p.surface,
            borderWidth: 1,
            borderColor: following ? p.accent : p.line,
          }}
        >
          <Icon
            name={following ? "check" : "plus"}
            size={17}
            color={following ? p.onAccent : p.accent}
          />
        </Pressable>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 5 }}
          accessibilityLabel={`${brand.name} categories`}
        >
          {categories.map(value => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={value === "All" ? "All store categories" : `Shop ${value}`}
              accessibilityState={{ selected: category === value }}
              onPress={() => {
                setCategory(value);
                scrollTo?.(0);
              }}
              style={target}
            >
              <View
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                  borderBottomWidth: category === value ? 2 : 0,
                  borderColor: p.accent,
                }}
              >
                <Text
                  style={{
                    color: category === value ? p.accent : p.muted,
                    fontSize: 12,
                    lineHeight: 17,
                    fontWeight: category === value ? "700" : "500",
                  }}
                >
                  {value === "All" ? "All pieces" : value}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Collection"
          onPress={() => setTryOnOnly(false)}
          style={{
            minHeight: 48,
            justifyContent: "center",
            paddingHorizontal: 12,
          }}
        >
          <Text style={{ color: !tryOnOnly ? p.accent : p.muted, fontSize: 12, fontWeight: "600" }}>
            Collection
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Try on pieces from ${brand.name}`}
          accessibilityState={{ selected: tryOnOnly }}
          onPress={() => setTryOnOnly(true)}
          style={{
            minHeight: 48,
            justifyContent: "center",
            paddingHorizontal: 12,
          }}
        >
          <Text style={{ color: tryOnOnly ? p.accent : p.muted, fontSize: 12, fontWeight: "600" }}>
            Try On
          </Text>
        </Pressable>
      </View>

    {tryOnOnly && (
      <View style={{ gap: 4 }}>
        <Text style={{ color: p.text, fontSize: 14, fontWeight: "700" }}>
          Choose a piece to try on
        </Text>
        <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>
          Select a piece with an available image. Your saved photo and confirmation are required before starting a try-on.
        </Text>
      </View>
    )}

      <Modal
        visible={showSort}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSort(false)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close sort options"
          onPress={() => setShowSort(false)}
          style={{
            flex: 1,
            minHeight: 48,
            backgroundColor: "rgba(0,0,0,0.25)",
          }}
        >
          <Pressable
            accessibilityRole="menu"
            onPress={() => {}}
            style={{
              position: "absolute",
              top: 120,
              right: 16,
              width: Math.min(260, window.width - 32),
              minHeight: 48,
              borderRadius: 16,
              padding: 12,
              backgroundColor: p.surface,
              borderWidth: 1,
              borderColor: p.line,
              gap: 8,
            }}
          >
            {([
              { value: "featured", label: "Catalogue order" },
              { value: "name", label: "Name A–Z" },
              { value: "price", label: "Price ↑ · by currency" },
            ] as const).map(option => {
              const selected = sort === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="menuitem"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setSort(option.value);
                    setShowSort(false);
                  }}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 12,
                    borderRadius: 12,
                    backgroundColor: selected ? p.accent : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text
                    style={{
                      color: selected ? p.onAccent : p.text,
                      fontSize: 14,
                      lineHeight: 20,
                      fontWeight: selected ? "700" : "500",
                    }}
                  >
                    {option.label}
                  </Text>
                  {selected && <Icon name="check" size={16} color={p.onAccent} />}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      <ProductGrid
        products={list}
        onView={open}
        onTryOn={tryOnOnly ? tryOn : undefined}
      />

      {!list.length && !app.catalogueLoading && (
        <ShoppingEmpty
          title={scoped.length ? "No matching pieces" : "This collection is empty"}
          description={
            scoped.length
              ? "Try another search or category within this store."
              : "No demo pieces are available here right now."
          }
          action={scoped.length ? "Reset store filters" : "Manage demo stores"}
          onPress={scoped.length ? reset : () => navigate({ name: "stores" })}
        />
      )}
      {brand.more && (
        <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, fontFamily }}>
          Showing up to 48 pieces from this demo store.
        </Text>
      )}
    </View>
  );
}
