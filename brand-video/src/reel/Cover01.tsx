import React from 'react';
import {AbsoluteFill, Img, OffthreadVideo, staticFile} from 'remotion';
import {brand} from '../brand/brand.config';
import {bodyFont} from '../brand/fonts';

/**
 * Instagram Reel cover. The headline and logo sit inside the centre 1080x1440
 * (3:4) area that the profile grid shows.
 */
export const Cover01: React.FC = () => (
  <AbsoluteFill style={{backgroundColor: '#05080f'}}>
    <OffthreadVideo src={staticFile('reel/video/shot01.mp4')} startFrom={45} muted style={{width: '100%', height: '100%', objectFit: 'cover'}} />
    <AbsoluteFill style={{background: 'linear-gradient(180deg, rgba(5,9,20,0.78) 0%, rgba(5,9,20,0.25) 34%, rgba(5,9,20,0) 50%, rgba(5,9,20,0.35) 70%, rgba(5,9,20,0.85) 100%)'}} />
    <AbsoluteFill style={{alignItems: 'center'}}>
      <div
        style={{
          marginTop: 330,
          width: 940,
          textAlign: 'center',
          fontFamily: 'PoppinsDeva, Poppins',
          fontWeight: 600,
          fontSize: 84,
          lineHeight: 1.35,
          color: '#FFFFFF',
          textShadow: '0 4px 18px rgba(0,0,0,0.7)',
        }}
      >
        जब सफर बीच रास्ते में
        <br />
        <span style={{color: brand.colors.logoOrange}}>रुक जाए...</span>
      </div>
    </AbsoluteFill>
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 300, fontFamily: bodyFont}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 26}}>
        <Img src={staticFile(brand.logo.src)} style={{width: 150, height: 150}} />
        <div style={{textAlign: 'left'}}>
          <div style={{fontFamily: 'Poppins', fontWeight: 600, fontSize: 70, color: '#fff', lineHeight: 1}}>{brand.name}</div>
          <div style={{fontSize: 32, fontWeight: 500, color: '#E6EAF0', marginTop: 10}}>
            Driving Safety, <span style={{color: brand.colors.logoOrange}}>Delivering Trust</span>
          </div>
        </div>
      </div>
      <div style={{marginTop: 26, fontSize: 30, fontWeight: 600, letterSpacing: '0.4em', color: brand.colors.logoOrange}}>COMING SOON</div>
    </AbsoluteFill>
  </AbsoluteFill>
);
