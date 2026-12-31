import React, { useEffect, useRef, useState } from "react";
import { Text } from "../Typography";
import { Modal, View } from "react-native";
import { apiFetch } from "../core/api";
import { metrics } from "../design";
import { Body, Button, Card, Icon, usePalette } from "../ui";
import { AccountNotice, AccountSection, ConsentRow, PhotoPreview } from "../AccountUI";
import { appendPhoto, discard, type LocalPhoto } from "./native";
import { hasNativeVision, visionUnavailableMessage } from "./vision";
import { CameraScanner } from "./CameraScanner";

export function PhotoEditor({ onSaved }: { onSaved?: () => void }) {
  const p = usePalette(),
    [photo, setPhoto] = useState<LocalPhoto | null>(null),
    [message, setMessage] = useState(""),
    [messageError, setMessageError] = useState(false),
    [consentNote, setConsentNote] = useState(""),
    [busy, setBusy] = useState(false),
    [rights, setRights] = useState(false),
    [scanning, setScanning] = useState(false),
    [approvedPhoto, setApprovedPhoto] = useState<LocalPhoto | null>(null),
    [confirming, setConfirming] = useState(false);
  const alive = useRef(true),
    working = useRef(false),
    current = useRef<LocalPhoto | null>(null),
    epoch = useRef(0),
    controller = useRef<AbortController | null>(null);
  const renderToken = epoch.current;

  function clear() {
    epoch.current++;
    controller.current?.abort();
    controller.current = null;
    void discard(current.current);
    current.current = null;
    setPhoto(null);
    setRights(false);
    setApprovedPhoto(null);
    setConsentNote("");
    setConfirming(false);
    setMessage("");
    setMessageError(false);
  }

  function startScan(candidate?: LocalPhoto) {
    if (
      !alive.current ||
      working.current ||
      renderToken !== epoch.current ||
      (candidate ? current.current !== candidate : current.current !== null)
    )
      return;
    clear();
    setScanning(true);
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      epoch.current++;
      controller.current?.abort();
      void discard(current.current);
    };
  }, []);

  async function save() {
    if (
      !alive.current ||
      renderToken !== epoch.current ||
      !photo ||
      approvedPhoto !== photo ||
      current.current !== photo ||
      !rights ||
      working.current
    )
      return;
    working.current = true;
    setBusy(true);
    setMessage("");
    setMessageError(false);
    const token = renderToken;
    controller.current = new AbortController();
    try {
      const form = new FormData();
      appendPhoto(form, "file", photo);
      const res = await apiFetch("/api/users/me/photo", {
        method: "POST",
        body: form,
        signal: controller.current.signal,
      });
      if (!res.ok)
        throw new Error(
          res.status === 401
            ? "Your session expired. Sign in again."
            : "Could not save your photo.",
        );
      if (
        alive.current &&
        token === epoch.current &&
        current.current === photo &&
        approvedPhoto === photo
      ) {
        clear();
        setMessage("Photo saved to your account.");
        onSaved?.();
      }
    } catch (e) {
      if (
        alive.current &&
        token === epoch.current &&
        current.current === photo &&
        approvedPhoto === photo
      ) {
        setMessageError(true);
        setMessage(e instanceof Error ? e.message : "Photo upload failed.");
      }
    } finally {
      working.current = false;
      // clear() bumps the epoch on success, so only the mounted check is safe here.
      if (alive.current) setBusy(false);
    }
  }

  return (
    <Card>
      <AccountSection
        step="Account photo"
        title={photo ? "Review your photo" : "Add a full-body photo"}
        description="Scan in even light, with your head and feet in view."
      />
      <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>
        JPEG, PNG or WebP · Up to 10 MiB · Up to 40 megapixels
      </Text>
      {!hasNativeVision && (
        <AccountNotice
          title="Photo checks unavailable"
          message={visionUnavailableMessage}
        />
      )}
      {scanning ? (
        <CameraScanner
          onCancel={() => {
            if (renderToken !== epoch.current) return;
            clear();
            setScanning(false);
          }}
          onAccepted={(next) => {
            if (!alive.current || renderToken !== epoch.current) {
              void discard(next);
              return;
            }
            epoch.current++;
            current.current = next;
            setPhoto(next);
            setApprovedPhoto(null);
            setRights(false);
            setConsentNote("");
            setScanning(false);
            setMessageError(false);
            setMessage("Photo passed the on-device checks. Review it before saving.");
          }}
        />
      ) : (
        <>
          {!photo && !busy && (
            <View
              style={{
                padding: metrics.gap,
                gap: metrics.compactGap,
                alignItems: "center",
                backgroundColor: p.tint,
                borderRadius: metrics.cardRadius,
                borderWidth: 1,
                borderStyle: "dashed",
                borderColor: p.line,
              }}
            >
              <Icon name="camera" size={22} color={p.accent} />
              <Text style={{ color: p.text, fontSize: 14, lineHeight: 20, fontWeight: "600", textAlign: "center" }}>
                Your photo goes here
              </Text>
              <Text style={{ color: p.muted, fontSize: 13, lineHeight: 19, textAlign: "center" }}>
                Review and confirm before anything is uploaded.
              </Text>
            </View>
          )}
          {!photo && (
            <Button
              secondary
              label="Scan full body automatically"
              icon="camera"
              disabled={busy || !hasNativeVision}
              onPress={() => startScan()}
            />
          )}
        </>
      )}
      {busy && <AccountNotice busy message="Saving your account photo…" />}
      {!!message && <AccountNotice message={message} error={messageError} />}
      {photo && !scanning && (
        <>
          <PhotoPreview
            compact
            source={{ uri: photo.uri }}
            label="Scanned full-body photo"
          />
          <Text style={{ color: p.muted, fontSize: 12, textAlign: "center" }}>
            {photo.width} × {photo.height} pixels · Local preview
          </Text>
          {!!photo.warning && <AccountNotice message={photo.warning} />}
          {approvedPhoto !== photo ? (
            <View style={{ gap: metrics.compactGap }}>
              <Button
                label="Keep this image"
                onPress={() => {
                  if (
                    renderToken !== epoch.current ||
                    current.current !== photo
                  )
                    return;
                  epoch.current++;
                  setApprovedPhoto(photo);
                  setRights(false);
                  setConsentNote("");
                  setMessage("Image kept. Confirm consent before saving.");
                }}
              />
              <Button
                secondary
                label="Discard & rescan"
                onPress={() => startScan(photo)}
              />
            </View>
          ) : (
            <>
              <ConsentRow
                checked={rights}
                disabled={busy}
                onChange={(value) => {
                  setRights(value);
                  if (value) setConsentNote("");
                }}
                label="I have permission to use this photo and agree to save it to my account on the configured Fashion Centre server."
              />
              {!!consentNote && (
                <Text
                  accessibilityRole="alert"
                  style={{ color: p.error, fontSize: 13, lineHeight: 19 }}
                >
                  {consentNote}
                </Text>
              )}
              <Button
                label={busy ? "Please wait…" : "Save photo to account"}
                disabled={busy}
                busy={busy}
                onPress={() => {
                  if (
                    approvedPhoto !== photo ||
                    current.current !== photo
                  )
                    return;
                  if (!rights) {
                    setConsentNote("Tick the consent box above to save this photo.");
                    return;
                  }
                  setConfirming(true);
                }}
              />
              <Button
                secondary
                label="Remove local photo"
                disabled={busy}
                onPress={() => {
                  if (
                    renderToken === epoch.current &&
                    current.current === photo
                  )
                    clear();
                }}
              />
            </>
          )}
        </>
      )}
      {!scanning && (
        <View style={{ gap: metrics.compactGap, paddingTop: 4 }}>
          <Body>Scans check pose, brightness and sharpness on your device. The photo is uploaded only after you confirm.</Body>
          <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18 }}>
            Leaving, replacing or removing clears the temporary preview.
            Originals in your photo library stay unchanged.
          </Text>
        </View>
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
              borderRadius: metrics.cardRadius,
              padding: metrics.gap,
              gap: metrics.compactGap,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{ color: p.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}
            >
              Save account photo?
            </Text>
            <Body>
              This photo will be sent to Fashion Centre and stored on its servers so it can
              be used for future try-ons. You can remove it from your account at any time.
            </Body>
            <Button
              label="Save photo"
              onPress={() => {
                setConfirming(false);
                void save();
              }}
            />
            <Button
              secondary
              label="Cancel"
              onPress={() => setConfirming(false)}
            />
          </View>
        </View>
      </Modal>
    </Card>
  );
}