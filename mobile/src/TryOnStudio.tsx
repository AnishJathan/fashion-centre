import React, { useEffect, useState } from 'react';
import { Text } from "./Typography";
import { Pressable, ScrollView, View } from "react-native";
import { apiFetch } from './core/api';
import { recentEntries, studioPhoto, type StudioPhoto } from './core/browsingHistory';
import { metrics } from './design';
import { PhotoEditor } from './photo/PhotoEditor';
import { useApp } from './state';
import { Body, Button, Card, Photo, Screen, Title, usePalette } from './ui';
import { AccountSection } from './AccountUI';
import type { Route } from './navigation';
import { HomeProductCard } from "./CommerceHome.tsx";
import { BrandMark } from './BrandMark.tsx';

export function TryOnStudio({ scope, navigate, signIn }: {
  scope?: string; navigate: (route: Route) => void; signIn: () => void;
}) {
  const app = useApp(), palette = usePalette();
  const [photo, setPhoto] = useState<StudioPhoto>('checking');
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setPhoto('checking');
    Promise.resolve().then(() => apiFetch('/api/auth/me', { signal: abort.signal, cache: 'no-store' })).then(studioPhoto)
      .then(result => { if (!abort.signal.aborted) setPhoto(result); })
      .catch(() => { if (!abort.signal.aborted) setPhoto('error'); });
    return () => abort.abort();
  }, [revision]);
  const products = app.products.filter(item => !scope || item.brandId === scope);
  const garments = recentEntries(app.browsing.products, products);
  const stores = recentEntries(app.browsing.stores, app.brands.filter(store => !scope || store.id === scope));
  return <Screen contentContainerStyle={{maxWidth: 704}}>
    <Card><AccountSection title="Your try-on photo" description={{
      checking: 'Checking your account…', ready: 'Your saved photo is ready. Choose a piece to try on.',
      missing: 'Add a full-body photo to try on a piece.', guest: 'Sign in to add your full-body photo.',
      error: 'We couldn’t check your photo. You can still browse your recent pieces.',
    }[photo]} />
      {photo === 'guest' && <Button label="Sign in to add a photo" onPress={signIn} />}
      {photo === 'missing' && (editing ? <PhotoEditor onSaved={() => { setEditing(false); setRevision(n => n + 1); }} /> :
        <Button label="Add a photo" onPress={() => setEditing(true)} />)}
      {photo === 'error' && <Button secondary label="Check again" onPress={() => setRevision(n => n + 1)} />}
    </Card>
    <AccountSection title="Recently viewed pieces" />
{garments.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 10}}>
  {garments.map(item => <View key={item.id} style={{ width: 170 }}>
    <HomeProductCard product={item} cardWidth={170} navigate={navigate} />
  </View>)}
</ScrollView> : <Body>{app.catalogueLoading ? 'Loading pieces…' : 'Open a product while browsing and it will appear here.'}</Body>}
    <AccountSection title="Recently visited stores" />
{stores.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
  {stores.map(store => {
    const storeProducts = app.products.filter(item => item.brandId === store.id);
    const count = storeProducts.length;
    const cover = storeProducts.find(item => !!item.image);
    return <Pressable
      key={store.id}
      accessibilityRole="button"
      accessibilityLabel={`Visit ${store.name}`}
      onPress={() => navigate({ name: 'brand', brandId: store.id })}
      style={{ width: 180, minHeight: 200, borderRadius: metrics.cardRadius, backgroundColor: palette.tint, overflow: 'hidden', padding: 16, gap: 12, alignItems: 'center' }}
    >
      {!!cover && <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <Photo embedded uri={cover.image} label={cover.name} height={200} allowRetry={false} />
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' }} />
      </View>}
<BrandMark id={store.id} name={store.name} size={40} />  
      <View style={{ gap: 4, alignItems: 'center' }}>
        <Text style={{ color: cover ? '#FFFFFF' : palette.text, fontSize: 16, lineHeight: 22, fontWeight: '700', textAlign: 'center' }}>{store.name}</Text>
        <Text style={{ color: cover ? '#FFFFFF' : palette.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>{count} {count === 1 ? 'piece' : 'pieces'}</Text>
      </View>
      <View style={{ marginTop: 'auto', minHeight: 36, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: cover ? '#FFFFFF' : palette.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: cover ? '#FFFFFF' : palette.accent, fontSize: 13, fontWeight: '700' }}>Visit store</Text>
      </View>
    </Pressable>;
  })}
</ScrollView> : <Body>{app.catalogueLoading ? 'Loading stores…' : 'Stores you explore on this device will appear here.'}</Body>}
    <Button label="Browse stores" onPress={() => navigate({name: 'brands'})}/>
  </Screen>;
}
