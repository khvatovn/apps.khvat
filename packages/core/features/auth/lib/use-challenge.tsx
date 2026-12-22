import React, { useEffect, useMemo, useState } from "react";

import {
  ChallengeTokens,
  sendWithChallenge,
} from "@nihongo/core/features/auth/lib/challenge-tokens";
import { useGatewayUrl } from "@nihongo/core/shared/lib/api-gateway";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { WebView, WebViewMessageEvent } from "react-native-webview";

export const useChallenge = () => {
  const { i18n } = useTranslation();
  const url = useGatewayUrl(`/${i18n.language}/challenge`);

  const [attempt, setAttempt] = useState(0);
  const tokens = useMemo(() => new ChallengeTokens(() => setAttempt((value) => value + 1)), []);

  useEffect(() => tokens.dispose, [tokens]);

  const onMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as { type?: string; token?: string };
      if (message.type === "solved" && message.token) tokens.onSolved(message.token);
      else if (message.type === "failed") tokens.onFailed();
    } catch {
      tokens.onFailed();
    }
  };

  const challengeView = url ? (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden>
      <WebView
        key={`${url}#${attempt}`}
        source={{ uri: url }}
        originWhitelist={[new URL(url).origin]}
        incognito
        onMessage={onMessage}
        onError={tokens.onFailed}
        onHttpError={tokens.onFailed}
        onContentProcessDidTerminate={tokens.onFailed}
        onRenderProcessGone={tokens.onFailed}
      />
    </View>
  ) : null;

  const withChallenge = <T extends { body: { error?: string } }>(
    send: (challenge?: string) => Promise<T>,
  ): Promise<T> => sendWithChallenge(tokens, send);

  return { challengeView, withChallenge };
};

const styles = StyleSheet.create({
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
    overflow: "hidden",
  },
});
