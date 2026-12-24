import React, { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "./state";
import { Text } from "./Typography";
import { Button, usePalette } from "./ui";

export type FilterSelection = {
  category?: string;
  store?: string;
  sort?: string;
  currency?: string;
};

type Option = { label: string; value: string };

function Group({ title, options, value, onChange }: {
  title: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
}) {
  const p = usePalette();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ gap: 6 }}>
      <Text style={{ color: p.muted, fontSize: 12, fontWeight: "600" }}>{title}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {options.map(option => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onChange(option.value)}
              style={{ minHeight: 48, minWidth: 48, justifyContent: "center", paddingHorizontal: 14, borderRadius: 24, borderWidth: 1, borderColor: selected ? p.accent : p.line, backgroundColor: selected ? p.tint : p.surface }}
            >
              <Text style={{ color: selected ? p.accent : p.text, fontSize: 13 }}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function FilterModal({ visible, initial, brandId, onClose, onApply }: {
  visible: boolean;
  initial?: FilterSelection;
  brandId?: string;
  onClose: () => void;
  onApply: (selection: FilterSelection) => void;
}) {
  const a = useApp();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const [category, setCategory] = useState("All");
  const [store, setStore] = useState("");
  const [sort, setSort] = useState("featured");
  const [currency, setCurrency] = useState("");

  // Start from the screen's current choices each time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setCategory(initial?.category || "All");
    setStore(initial?.store || "");
    setSort(initial?.sort || "featured");
    setCurrency(initial?.currency || "");
  }, [visible]);

  const products = a.products.filter(x => !brandId || x.brandId === brandId);
  const categories = [...new Set(products.map(x => x.category).filter(Boolean))];
  const currencies = [...new Set(products.flatMap(x => x.variants.map(v => v.currency)))].sort();

  function reset() {
    setCategory("All");
    setStore("");
    setSort("featured");
    setCurrency("");
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end",borderRadius: 20, overflow: "hidden" }}>
        <Pressable
          accessibilityLabel="Close filters"
          onPress={onClose}
          style={{ position: "absolute", top: 0, bottom: 0, right: 0, left: 0, backgroundColor: "rgba(0,0,0,0.35)" }}
        />
        <View style={{ maxHeight: "80%", backgroundColor: p.background, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 16, paddingBottom: insets.bottom + 16, gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: p.text, fontSize: 16, fontWeight: "700" }}>Filters & sort</Text>
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 14 }}>
            <Group title="Category" value={category} onChange={setCategory}
              options={["All", ...categories].map(c => ({ label: c, value: c }))} />
            <Group title="Store" value={store} onChange={setStore}
              options={[{ label: "All stores", value: "" }, ...a.brands.map(b => ({ label: b.name, value: b.id }))]} />
            <Group title="Sort" value={sort} onChange={setSort}
              options={[
                { label: "Catalogue order", value: "featured" },
                { label: "Name A–Z", value: "name" },
                { label: "Price ↑", value: "price" },
                ...(a.products.some(x => x.createdAt) ? [{ label: "Newest", value: "newest" }] : []),
              ]} />
            <Group title="Currency" value={currency} onChange={setCurrency}
              options={[{ label: "All", value: "" }, ...currencies.map(c => ({ label: c, value: c }))]} />
          </ScrollView>
          <Button label="Show results" onPress={() => { onClose(); onApply({ category, store, sort, currency }); }} />
          <Button secondary label="Reset" onPress={reset} />
        </View>
      </View>
    </Modal>
  );
}