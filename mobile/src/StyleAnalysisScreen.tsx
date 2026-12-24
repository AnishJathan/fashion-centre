import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "./Typography";
import { useApp } from "./state";
import { HomeProductCard } from "./CommerceHome.tsx";
import type { Product } from "./core/domain";
import {
  genders,
  ageGroups,
  occasions,
  styles as styleOptions,
  colours,
  fitPreferences,
  priorities,
  budgets,
  hasCompleteStylePreferences,
  quizSession,
  type StylePreferences,
} from "./styleAnalysis";
import { matchProducts } from "./styleMatching";
import { ProductGrid } from "./ShoppingComponents";
import type { Route } from "./navigation";
import {
  Screen,
  Title,
  Heading,
  Body,
  Button,
  Card,
  usePalette,
  Icon,
} from "./ui";

type Props = {
  navigate: (route: Route) => void;
};

const shoppingCategories = [
  "Tops / Shirts",
  "T-shirts",
  "Dresses",
  "Trousers / Jeans",
  "Skirts",
  "Co-ord sets",
  "Jackets / Blazers",
  "Shoes",
  "Bags / Accessories",
  "Other",
] as const;

function toggleValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

function SelectionGroup({
  label,
  description,
  options,
  selected,
  onChange,
  multiple = true,
  maxSelections,
  exclusiveOption,
}: {
  label: string;
  description?: string;
  options: readonly string[];
  selected: string[];
  onChange: (values: string[]) => void;
  multiple?: boolean;
  maxSelections?: number;
  exclusiveOption?: string;
}) {
  const palette = usePalette();

  return (
    <Card>
      <View style={{ gap: 4 }}>
        <Heading>{label}</Heading>
        {!!description && <Body>{description}</Body>}
      </View>

      <View
        accessibilityRole={multiple ? "group" : "radiogroup"}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        {options.map((option) => {
          const active = selected.includes(option);

          return (
            <Pressable
              key={option}
              accessibilityRole={multiple ? "checkbox" : "radio"}
              accessibilityState={{ checked: active }}
              onPress={() => {
                if (!multiple) {
                  onChange(active ? [] : [option]);
                  return;
                }

                if (active) {
                  onChange(selected.filter((item) => item !== option));
                  return;
                }

                if (exclusiveOption === option) {
                  onChange([option]);
                  return;
                }

                const next = selected.filter(
                  (item) => item !== exclusiveOption,
                );

                if (
                  maxSelections !== undefined &&
                  next.length >= maxSelections
                ) {
                  return;
                }

                onChange([...next, option]);
              }}
              style={({ pressed }) => ({
                minHeight: 48,
                minWidth: 48,
                justifyContent: "center",
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <View
                style={{
                  borderWidth: 1,
                  borderColor: active ? palette.accent : palette.line,
                  backgroundColor: active ? palette.tint : palette.surface,
                  borderRadius: 24,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                }}
              >
                <Text
                  style={{
                    color: active ? palette.accent : palette.text,
                    fontSize: 13,
                    lineHeight: 18,
                    fontWeight: active ? "700" : "400",
                  }}
                >
                  {active ? "✓ " : ""}
                  {option}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

type QuestionKey =
  | "gender" | "ageGroup" | "occasions" | "styles" | "categories"
  | "colours" | "fitPreferences" | "priorities" | "budget";

type Question = {
  key: QuestionKey;
  title: string;
  description?: string;
  options: readonly string[];
  multiple: boolean;
  required: boolean;
  max?: number;
  exclusive?: string;
};

const questions: Question[] = [
  { key: "gender", title: "What is your gender?", description: "Optional", options: genders, multiple: false, required: false },
  { key: "ageGroup", title: "What is your age group?", description: "Optional", options: ageGroups, multiple: false, required: false },
  { key: "occasions", title: "What occasions do you usually shop for?", description: "Select all that apply.", options: occasions, multiple: true, required: true },
  { key: "styles", title: "Which styles do you like?", description: "Select all that apply.", options: styleOptions, multiple: true, required: true },
  { key: "categories", title: "What do you usually shop for?", description: "Select all that apply.", options: shoppingCategories, multiple: true, required: true },
  { key: "colours", title: "Which colours do you prefer?", description: "Or choose No colour preference.", options: colours, multiple: true, required: true, exclusive: "No colour preference" },
  { key: "fitPreferences", title: "What type of fit do you prefer?", description: "Select all that apply.", options: fitPreferences, multiple: true, required: true },
  { key: "priorities", title: "What matters most when buying clothes?", description: "Select up to 3.", options: priorities, multiple: true, required: true, max: 3 },
  { key: "budget", title: "What is your usual shopping budget?", options: budgets, multiple: false, required: true },
];

function answerOf(d: StylePreferences, key: QuestionKey): string[] {
  const value = d[key];
  return Array.isArray(value) ? value : value ? [value] : [];
}

function withAnswer(d: StylePreferences, q: Question, values: string[]): StylePreferences {
  return { ...d, [q.key]: q.multiple ? values : (values[0] ?? "") } as StylePreferences;
}
function RecommendationGrid({ products, navigate }: { products: Product[]; navigate: (route: Route) => void }) {
  const [width, setWidth] = useState(0);
  const gap = 10;
  const columns = width >= 600 ? 3 : 2;
  const cardWidth = Math.floor((width - gap * (columns - 1)) / columns);

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: 16 }}
    >
      {width > 0 && products.map((product) => (
        <HomeProductCard
          key={`${product.brandId}:${product.id}`}
          product={product}
          cardWidth={cardWidth}
          navigate={navigate}
        />
      ))}
    </View>
  );
}

export function StyleAnalysisScreen({ navigate }: Props) {
  const app = useApp();
  const palette = usePalette();
  const saved = hasCompleteStylePreferences(app.stylePreferences);

  const [draft, setDraft] = useState<StylePreferences>(() => app.stylePreferences);
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(!saved);
  const [initialised, setInitialised] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!app.stylePreferencesAccountId || app.stylePreferencesLoading || initialised) return;
    setDraft(app.stylePreferences);
    setEditing(!saved);
    setInitialised(true);
  }, [app.stylePreferencesAccountId, app.stylePreferencesLoading, app.stylePreferences, saved, initialised]);

  const recommendations = useMemo(
    () => matchProducts(app.products, app.stylePreferences),
    [app.products, app.stylePreferences],
  );

  const q = questions[step];

  async function save(next: StylePreferences) {
    const accountId = app.stylePreferencesAccountId;
    if (!accountId) {
      setMessage("Please sign in again to save your style preferences.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      await app.setStylePreferences(accountId, next);
      setEditing(false); // show recommendations on this screen
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save your preferences. Please try again.");
    } finally {
      setSaving(false);
    }
  }

   function advance(next: StylePreferences) {
    setMessage("");
    if (step < questions.length - 1) {
      setStep(step + 1);
    } else if (!hasCompleteStylePreferences(next)) {
      leaveQuiz(); // nothing answered, so there is nothing to save
    } else {
      void save(next);
    }
  }

  function choose(values: string[]) {
    setDraft(withAnswer(draft, q, values));
    setMessage("");
  }

  function leaveQuiz() {
    quizSession.dismissed = true;
    navigate({ name: "home" });
  }

  if (app.stylePreferencesLoading || !initialised) {
    return (
      <Screen contentContainerStyle={{ gap: 14, paddingBottom: 32 }}>
        <Title>Style Analysis</Title>
        <Body>Loading your saved style preferences...</Body>
      </Screen>
    );
  }

  if (editing) {

    const isLast = step === questions.length - 1;
    const answered = answerOf(draft, q.key).length > 0;
     const nextLabel = isLast ? "See results" : answered ? "Next" : "Skip";
     const blocked = saving || !app.ready;
return (
  <Screen contentContainerStyle={{ gap: 14, paddingBottom: 32 }}>
    <View style={{marginTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Text style={{ color: palette.accent, fontSize: 13, fontWeight: "700" }}>
        QUESTION {step + 1} OF {questions.length}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Skip question"
        disabled={blocked}
        hitSlop={8}
        onPress={() => {
          const next = withAnswer(draft, q, answerOf(app.stylePreferences, q.key));
          setDraft(next);
          advance(next);
        }}
        style={{ minHeight: 32, justifyContent: "center" }}
      >
        <Text style={{ color: palette.muted, fontSize: 13, fontWeight: "600" }}>Skip</Text>
      </Pressable>
    </View>

    <View style={{ height: 4, backgroundColor: palette.line, borderRadius: 2, overflow: "hidden" }}>
      <View style={{ height: 4, width: `${((step + 1) / questions.length) * 100}%`, backgroundColor: palette.accent }} />
    </View>

    <SelectionGroup
      key={q.key}
      label={q.title}
      description={q.description}
      options={q.options}
      selected={answerOf(draft, q.key)}
      multiple={q.multiple}
      maxSelections={q.max}
      exclusiveOption={q.exclusive}
      onChange={choose}
    />

    {!!message && (
      <Text accessibilityLiveRegion="polite" style={{ color: palette.error, fontSize: 13 }}>{message}</Text>
    )}

    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      {step > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous question"
          disabled={saving}
          onPress={() => { setMessage(""); setStep(step - 1); }}
          style={{ width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: palette.line, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="arrow-left" size={20} color={palette.text} />
        </Pressable>
      ) : <View style={{ width: 48 }} />}
      <Pressable
        accessibilityRole="button"
        disabled={saving}
        hitSlop={6}
        onPress={saved
          ? () => { setDraft(app.stylePreferences); setMessage(""); setEditing(false); }
          : leaveQuiz}
        style={({ pressed }) => ({
          height: 38,
          paddingHorizontal: 18,
          borderRadius: 19,
          borderWidth: 1,
          borderColor: palette.line,
          backgroundColor: palette.surface,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed || saving ? 0.6 : 1,
        })}
      >
      <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
        {saved ? "Cancel" : "Browse instead"}
      </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isLast ? "See results" : "Next question"}
        accessibilityState={{ disabled: blocked, busy: saving }}
        disabled={blocked}
        onPress={() => advance(draft)}
        style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: palette.accent, alignItems: "center", justifyContent: "center", opacity: blocked ? 0.6 : 1 }}
      >
        {saving
          ? <ActivityIndicator color={palette.onAccent} />
          : <Icon name={isLast ? "check" : "arrow-right"} size={20} color={palette.onAccent} />}
      </Pressable>
    </View>
  </Screen>
);
  }

  return (
    <Screen contentContainerStyle={{ gap: 14, paddingBottom: 32 }}>
      <Title>Recommended for you</Title>
      <Body>Ranked using your saved style preferences. Every product stays available to browse.</Body>

      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button label="Browse all products" onPress={() => navigate({ name: "home" })} />
        <Button secondary label="Edit preferences" onPress={() => { setDraft(app.stylePreferences); setStep(0); setMessage(""); setEditing(true); }} />
      </View>

      {recommendations.length === 0 ? (
        <Card>
          <Heading>No catalogue products available yet</Heading>
          <Body>Recommendations will appear when products are loaded into Fashion Centre.</Body>
        </Card>
      ) : (
        <>
<RecommendationGrid
  products={recommendations.slice(0, 12).map((m) => m.product)}
  navigate={navigate}
/>
        </>
      )}
    </Screen>
  );
}