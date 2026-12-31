import { runCaptureStep, shouldStopScanner } from "./scanSession";
import React, { useEffect, useRef, useState } from "react";
import { Text } from "../Typography";
import { AppState, Modal, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as FS from "expo-file-system/legacy";
import { metrics } from "../design";
import { Button, usePalette } from "../ui";
import { AccountNotice } from "../AccountUI";
import {
  analyzePhoto,
  hasNativeVision,
  requireGoodPhoto,
  visionUnavailableMessage,
} from "./vision";
import { CaptureGate } from "./quality";
import { discard, normalizeLocalPhoto, type LocalPhoto } from "./native";

export function CameraScanner({
  onAccepted,
  onCancel,
}: {
  onAccepted: (photo: LocalPhoto) => void;
  onCancel: () => void;
}) {
  const p = usePalette(),
    insets = useSafeAreaInsets(),
    [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false),
    [message, setMessage] = useState("Starting camera…"),
    [failed, setFailed] = useState(false),
    [permissionState, setPermissionState] = useState(
      permission?.granted ? "granted" : "requesting",
    );
  const camera = useRef<CameraView>(null),
    accepted = useRef(onAccepted),
    cancel = useRef(onCancel);
  const permissionPending = useRef(!permission?.granted);
  accepted.current = onAccepted;
  cancel.current = onCancel;
  useEffect(() => {
    let active = true;
    if (hasNativeVision && !permission?.granted)
      void requestPermission()
        .then((r) => {
          if (active) {
            setPermissionState(r.granted ? "granted" : "denied");
            if (!r.granted)
              setMessage(
                "Camera permission was not granted. Choose a photo or change camera access in your device settings.",
              );
          }
        })
        .catch(() => {
          if (active) {
            setPermissionState("denied");
            setMessage("Camera permission could not be requested.");
          }
        })
        .finally(() => {
          permissionPending.current = false;
        });
    else permissionPending.current = false;
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (shouldStopScanner(state, permissionPending.current)) cancel.current();
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!ready || !permission?.granted || !hasNativeVision || failed) return;
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const gate = new CaptureGate();
    async function scan() {
      try {
        const photo = await runCaptureStep({
          active: () => active,
          gate,
          now: Date.now,
          capture: (quality) =>
            camera.current?.takePictureAsync({
              quality,
              exif: false,
              base64: false,
              shutterSound: false,
            }) ?? Promise.resolve(undefined),
          analyze: async (uri) => (await analyzePhoto(uri, true)).feedback,
          normalize: (uri) => normalizeLocalPhoto(uri, "image/jpeg"),
          validate: async (photo) => {
            await requireGoodPhoto(photo.uri);
          },
          remove: (uri) => FS.deleteAsync(uri, { idempotent: true }),
          message: setMessage,
        });
        if (photo) {
          if (!active) {
            await discard(photo);
            return;
          }
          active = false;
          accepted.current(photo);
          return;
        }
      } catch (e) {
        if (active)
          setMessage(
            e instanceof Error
              ? e.message
              : "Photo analysis failed. Try again or choose a photo.",
          );
      } finally {
        if (active) timer = setTimeout(() => void scan(), 350);
      }
    }
    void scan();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      gate.reset();
    };
  }, [ready, permission?.granted, failed]);
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onCancel}
    >
      <View
        accessibilityViewIsModal
        style={{ flex: 1, backgroundColor: "#000000" }}
      >
        {hasNativeVision && permission?.granted && !failed && (
          <>
            <CameraView
              ref={camera}
              facing="front"
              mode="picture"
              mirror={false}
              style={{ flex: 1 }}
              onCameraReady={() => setReady(true)}
              onMountError={() => {
                setFailed(true);
                setMessage(
                  "The camera could not start. Close the scanner and choose a photo instead.",
                );
              }}
            />
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                top: "13%",
                bottom: "8%",
                left: "22%",
                right: "22%",
                borderWidth: 2,
                borderColor: "rgba(255,255,255,0.85)",
                borderStyle: "dashed",
                borderRadius: 70,
              }}
            />
          </>
        )}
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: insets.top + metrics.gap,
            left: metrics.gap,
            right: metrics.gap,
            gap: metrics.compactGap,
          }}
        >
          <Text
            style={{
              color: "#FFFFFF",
              fontSize: 19,
              lineHeight: 25,
              fontWeight: "700",
            }}
          >
            Full-body scan
          </Text>
          <Text style={{ color: "#FFFFFF", fontSize: 14, lineHeight: 20 }}>
            Stand 2–3 steps back. Keep your head and feet visible, then hold
            still.
          </Text>
          {hasNativeVision && permission?.granted && !failed && (
            <Text
              style={{
                alignSelf: "flex-start",
                overflow: "hidden",
                color: "#FFFFFF",
                backgroundColor: "rgba(23,19,30,0.8)",
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 16,
                fontSize: 12,
                fontWeight: "600",
              }}
            >
              Automatic capture · Front camera
            </Text>
          )}
        </View>
        <View
          style={{
            position: "absolute",
            left: metrics.gap,
            right: metrics.gap,
            bottom: insets.bottom + metrics.gap,
            gap: metrics.compactGap,
          }}
        >
          <View
            style={{
              backgroundColor: p.surface,
              borderColor: p.line,
              borderWidth: 1,
              borderRadius: metrics.controlRadius,
              paddingHorizontal: metrics.compactGap,
              paddingVertical: metrics.compactGap,
            }}
          >
            <AccountNotice
              title={
                !hasNativeVision
                  ? "Scanner unavailable"
                  : failed || permissionState === "denied"
                    ? "Camera needs attention"
                    : ready
                      ? "Live guidance"
                      : "Getting ready"
              }
              busy={
                hasNativeVision &&
                !failed &&
                permissionState !== "denied" &&
                !ready
              }
              error={hasNativeVision && (failed || permissionState === "denied")}
              message={hasNativeVision ? message : visionUnavailableMessage}
            />
          </View>
          <Button
            secondary
            label="Close scanner"
            onPress={onCancel}
            style={{ alignSelf: "stretch" }}
          />
          <Text style={{ color: "#FFFFFF", fontSize: 12, lineHeight: 18 }}>
            Your head, shoulders, hips, knees and ankles must stay visible for
            several checks. Capture is automatic; there is no shutter button.
            Images are analysed on this device and are not uploaded.
          </Text>
        </View>
      </View>
    </Modal>
  );
}
