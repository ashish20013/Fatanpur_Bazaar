import React from 'react';

/** Browser stand-in: shows what the page would hold, without going to YouTube. */
export function WebView({ source }: { source: { html?: string; uri?: string } }): React.JSX.Element {
  const src = /<iframe src="([^"]+)"/.exec(source.html ?? '')?.[1] ?? source.uri ?? '';
  return <div data-webview={src} style={{ flex: 1, height: '100%', background: '#000' }} />;
}
