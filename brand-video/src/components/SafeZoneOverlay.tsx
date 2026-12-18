import React from 'react';
import {AbsoluteFill} from 'remotion';
import {brand} from '../brand/brand.config';

/**
 * Debug overlay for Instagram Reels / Stories safe zones. Toggle it with the
 * `showSafeZones` prop in Remotion Studio. Never rendered in the final MP4
 * unless you turn it on.
 */
export const SafeZoneOverlay: React.FC = () => {
  const {top, bottom, side} = brand.layout.safe;
  const shade = 'rgba(255,0,80,0.22)';
  const label: React.CSSProperties = {color: '#fff', font: '600 26px sans-serif', padding: 12};
  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      <div style={{position: 'absolute', top: 0, left: 0, right: 0, height: top, background: shade, ...label}}>
        Top UI ({top}px)
      </div>
      <div style={{position: 'absolute', bottom: 0, left: 0, right: 0, height: bottom, background: shade, ...label}}>
        Caption / buttons ({bottom}px)
      </div>
      <div style={{position: 'absolute', top, bottom, left: 0, width: side, background: shade}} />
      <div style={{position: 'absolute', top, bottom, right: 0, width: side, background: shade}} />
      <div
        style={{
          position: 'absolute',
          top,
          bottom,
          left: side,
          right: side,
          border: '2px dashed rgba(0,255,170,0.8)',
        }}
      />
    </AbsoluteFill>
  );
};
