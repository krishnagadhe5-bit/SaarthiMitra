import React from 'react';
import { Image, Linking, StyleSheet, View } from 'react-native';
import { Text } from './T';
import { colors, font, radius, spacing } from '../constants/theme';
import type { IconName } from '../constants/options';
import { labelOf, BREAKDOWN_CATEGORIES, TRUCK_TYPES } from '../constants/options';
import { AuthImage, Badge, Button, Card, Icon, SampleBadge, StatusBadge } from './ui';
import type { AppNotification, DriverProfile, LocationPayload, Provider, ServiceSummary, Truck } from '../types';
import { useApp } from '../context/AppContext';
import { APP_NAME, LOGO_ASPECT, LOGO_IMAGE } from '../constants/brand';
import { formatDateTime, formatKm, KYC_LABEL, requestTypeLabel, timeAgo, toneOf } from '../utils/format';
import { openDirections, type PermissionState } from '../services/location';

/**
 * The official SaarthiMitra logo image with the app name. The image is always drawn square (its real aspect
 * ratio) and never recoloured. `stacked` puts the name under the logo (splash, login).
 */
export function Logo({ size = 40, stacked }: { size?: number; stacked?: boolean }) {
  const name = (
    <Text style={[s.logoText, { fontSize: stacked ? size * 0.36 : size * 0.5, marginTop: stacked ? spacing.sm : 0, marginLeft: stacked ? 0 : size * 0.25 }]}>
      <Text style={{ color: colors.primary }}>Saarthi</Text><Text style={{ color: colors.secondary }}>Mitra</Text>
    </Text>
  );
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: 'center' }} accessibilityLabel={APP_NAME}>
      <Image source={LOGO_IMAGE} resizeMode="contain" style={{ height: size, width: size * LOGO_ASPECT }} />
      {name}
    </View>
  );
}

export function LocationCard({ location, permission, gpsEnabled, error, locating, updatedAt, onRefresh, onAllow, labels }: {
  location: LocationPayload | null; permission: PermissionState; gpsEnabled: boolean; error: string | null; locating: boolean;
  updatedAt: string | null; onRefresh: () => void; onAllow: () => void;
  labels: { title: string; refresh: string; off: string; allow: string };
}) {
  const statusTone = location && permission === 'granted' ? 'success' : 'warning';
  return (
    <Card>
      <View style={s.rowBetween}>
        <View style={s.row}>
          <Icon name="crosshairs-gps" size={22} color={colors.text} />
          <Text style={s.cardTitle}>{labels.title}</Text>
        </View>
        <Badge tone={statusTone} label={permission !== 'granted' ? 'Permission needed' : !gpsEnabled ? 'GPS off' : location ? (location.source === 'MANUAL' ? 'Manual' : 'GPS on') : 'Searching'} />
      </View>
      {location ? (
        <>
          <Text style={s.locAddress}>{location.address || `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`}</Text>
          <Text style={s.muted}>
            {[location.city, location.state].filter(Boolean).join(', ') || 'City not available'}
            {location.accuracy ? ` · ±${Math.round(location.accuracy)} m` : ''}
            {updatedAt ? ` · ${timeAgo(updatedAt)}` : ' · last saved location'}
          </Text>
        </>
      ) : (
        <Text style={[s.muted, { marginTop: 6 }]}>{error || labels.off}</Text>
      )}
      <View style={[s.row, { marginTop: spacing.md, gap: spacing.sm }]}>
        {permission === 'granted' ? (
          <Button small title={labels.refresh} icon="refresh" variant="secondary" loading={locating} onPress={onRefresh} style={{ flex: 1 }} />
        ) : (
          <Button small title={labels.allow} icon="map-marker" onPress={onAllow} style={{ flex: 1 }} />
        )}
      </View>
    </Card>
  );
}

export function DriverProfileCard({ profile }: { profile: DriverProfile }) {
  const kyc = profile.kyc.status;
  return (
    <Card>
      <View style={s.row}>
        {profile.photoUrl ? <AuthImage path={profile.photoUrl} style={s.avatar} /> : (
          <View style={[s.avatar, s.avatarEmpty]}><Icon name="account" size={36} color={colors.textMuted} /></View>
        )}
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <View style={s.row}>
            <Text style={s.name}>{profile.fullName}</Text>
            {kyc === 'VERIFIED' ? <Icon name="check-decagram" size={20} color={colors.success} style={{ marginLeft: 6 }} /> : null}
          </View>
          <Text style={s.muted}>{profile.countryCode} {profile.phone}</Text>
          <View style={{ marginTop: 6 }}><Badge label={`Licence: ${KYC_LABEL[kyc] || kyc}`} tone={toneOf(kyc)} /></View>
        </View>
      </View>
    </Card>
  );
}

export function TruckCard({ truck, onPress }: { truck: Truck; onPress?: () => void }) {
  return (
    <Card onPress={onPress}>
      <View style={s.row}>
        {truck.photoUrl ? <AuthImage path={truck.photoUrl} style={s.truckImg} /> : (
          <View style={[s.truckImg, s.avatarEmpty]}><Icon name="truck" size={32} color={colors.textMuted} /></View>
        )}
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
            <Text style={[s.reg, { flexShrink: 1 }]}>{truck.registrationNumber}</Text>
            {truck.isPrimary ? <Badge label="Primary" tone="info" /> : null}
          </View>
          <Text style={s.muted}>{[truck.manufacturer, truck.model].filter(Boolean).join(' ') || 'Model not added'}</Text>
          <Text style={s.muted}>{labelOf(TRUCK_TYPES, truck.truckType)}{truck.tyre ? ` · Tyre ${truck.tyre.tyreSize}` : ''}</Text>
          <View style={{ marginTop: 6 }}><Badge label={`RC: ${KYC_LABEL[truck.verificationStatus] || truck.verificationStatus}`} tone={toneOf(truck.verificationStatus)} /></View>
        </View>
        {onPress ? <Icon name="chevron-right" size={26} color={colors.textMuted} /> : null}
      </View>
    </Card>
  );
}

/** Mechanic or tyre-shop card. Shows only data that really exists: ratings, availability and verification are never invented. */
export function ProviderCard({ provider, onPress, footer }: { provider: Provider; onPress?: () => void; footer?: React.ReactNode }) {
  const { tx } = useApp();
  const isMech = provider.type === 'MECHANIC';
  return (
    <Card onPress={onPress}>
      <View style={s.row}>
        <View style={[s.provIcon, { backgroundColor: isMech ? colors.infoSoft : colors.secondaryLight }]}>
          <Icon name={isMech ? 'wrench' : 'tire'} size={28} color={isMech ? colors.info : colors.secondary} />
        </View>
        <View style={{ flex: 1, marginLeft: spacing.md }}>
          <Text style={s.name} numberOfLines={2}>{provider.name}</Text>
          <Text style={s.muted} numberOfLines={1}>
            {provider.distanceKm != null ? tx(`${formatKm(provider.distanceKm)} away`) : provider.address || ''}
            {provider.ratingAvg != null ? ` · ★ ${provider.ratingAvg.toFixed(1)} (${provider.ratingCount})` : ''}
          </Text>
          {provider.distanceKm != null && provider.address ? <Text style={s.muted} numberOfLines={2}>{provider.address}</Text> : null}
          {provider.mechanicName ? <Text style={s.muted} numberOfLines={1}>Mechanic: {provider.mechanicName}</Text> : null}
        </View>
      </View>
      <View style={[s.row, { flexWrap: 'wrap', gap: 6, marginTop: spacing.sm }]}>
        {provider.comesTo ? <Badge label={`Comes to you: ${provider.comesTo}`} tone="success" icon="truck-fast" /> : null}
        {provider.isSample ? <SampleBadge /> : null}
        {provider.source === 'OSM' ? <Badge label="OpenStreetMap" tone="neutral" icon="map-outline" /> : null}
        {provider.source === 'SAARTHIMITRA' ? <Badge label="Listed by SaarthiMitra" tone="info" icon="clipboard-check-outline" /> : null}
        <Badge label={provider.verificationStatus === 'VERIFIED' ? 'Verified' : 'Not verified'} tone={provider.verificationStatus === 'VERIFIED' ? 'success' : 'neutral'} />
        {provider.isAvailable != null ? <Badge label={provider.isAvailable ? 'Available' : 'Unavailable'} tone={provider.isAvailable ? 'success' : 'danger'} /> : null}
      </View>
      {provider.openingHours ? <Text style={[s.muted, { marginTop: 6 }]} numberOfLines={2}>Hours (OpenStreetMap): {provider.openingHours}</Text> : null}
      {isMech && provider.source === 'SAARTHIMITRA' && provider.specialization ? <Text style={[s.muted, { marginTop: 6 }]} numberOfLines={2}>Repairs: {provider.specialization}</Text> : null}
      {isMech && provider.skills.length ? (
        <Text style={[s.muted, { marginTop: 6 }]} numberOfLines={2}>Skills: {provider.skills.map((k) => labelOf(BREAKDOWN_CATEGORIES, k)).join(', ')}</Text>
      ) : null}
      {!isMech && provider.brands.length ? <Text style={[s.muted, { marginTop: 6 }]} numberOfLines={2}>Brands: {provider.brands.join(', ')}</Text> : null}
      {footer}
    </Card>
  );
}

export function ContactActions({ phone, location, label }: { phone?: string | null; location?: { lat: number; lng: number } | null; label?: string }) {
  return (
    <View style={[s.row, { gap: spacing.sm, marginTop: spacing.md }]}>
      {phone ? <Button small title="Call" icon="phone" variant="success" onPress={() => Linking.openURL(`tel:${phone}`)} style={{ flex: 1 }} /> : null}
      {location ? <Button small title="Directions" icon="navigation" variant="secondary" onPress={() => openDirections(location, label)} style={{ flex: 1 }} /> : null}
    </View>
  );
}

export function ServiceRequestCard({ item, onPress }: { item: ServiceSummary; onPress: () => void }) {
  const icon: IconName = item.type === 'TYRE' ? 'tire' : item.type === 'BREAKDOWN' ? 'alarm-light' : 'wrench';
  return (
    <Card onPress={onPress} tone={toneOf(item.status)}>
      <View style={s.rowBetween}>
        <View style={[s.row, { flex: 1 }]}>
          <Icon name={icon} size={22} color={colors.text} />
          <Text style={[s.cardTitle, { flexShrink: 1 }]} numberOfLines={1}>{requestTypeLabel(item.type)}</Text>
        </View>
        <Text style={[s.mono, { marginLeft: spacing.sm }]}>{item.publicId}</Text>
      </View>
      <View style={{ marginTop: 8 }}><StatusBadge status={item.status} label={item.statusLabel} /></View>
      <Text style={[s.muted, { marginTop: 8 }]}>
        {item.category ? `${labelOf(BREAKDOWN_CATEGORIES, item.category)} · ` : ''}{formatDateTime(item.createdAt)}
      </Text>
      {item.location ? <Text style={s.muted} numberOfLines={1}>{item.location.address || `${item.location.lat.toFixed(4)}, ${item.location.lng.toFixed(4)}`}</Text> : null}
      {item.providerName ? <Text style={s.muted}>Provider: {item.providerName}</Text> : null}
    </Card>
  );
}

export function NotificationCard({ n, onPress }: { n: AppNotification; onPress: () => void }) {
  return (
    <Card onPress={onPress} style={!n.isRead ? { borderWidth: 1.5, borderColor: colors.accent } : undefined}>
      <View style={s.rowBetween}>
        <Text style={[s.cardTitle, { marginLeft: 0, flex: 1 }, !n.isRead && { color: colors.accent }]} numberOfLines={1}>{n.title}</Text>
        {!n.isRead ? <View style={s.dot} /> : null}
      </View>
      <Text style={[s.body, { marginTop: 4 }]}>{n.body}</Text>
      <Text style={[s.muted, { marginTop: 4 }]}>{timeAgo(n.createdAt)}</Text>
    </Card>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logoText: { fontWeight: '900', letterSpacing: 0.3 },
  cardTitle: { fontSize: font.body, fontWeight: '800', color: colors.text, marginLeft: 8 },
  locAddress: { fontSize: font.body, fontWeight: '600', color: colors.text, marginTop: spacing.sm },
  muted: { fontSize: font.small, color: colors.textMuted, marginTop: 2 },
  body: { fontSize: font.body, color: colors.text },
  avatar: { width: 64, height: 64, borderRadius: 32 },
  avatarEmpty: { backgroundColor: colors.neutralSoft, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: font.h3, fontWeight: '800', color: colors.text, flexShrink: 1 },
  truckImg: { width: 64, height: 64, borderRadius: radius.md },
  reg: { fontSize: font.h3, fontWeight: '900', color: colors.text, letterSpacing: 1 },
  provIcon: { width: 52, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  mono: { fontSize: font.tiny, color: colors.textMuted, fontWeight: '700' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
});
