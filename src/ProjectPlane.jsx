import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useLoader, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { Billboard, Html, shaderMaterial } from '@react-three/drei';
import { extend } from '@react-three/fiber';

const RoundedRectMaterial = shaderMaterial(
  { map: null, radius: 0.15, smoothness: 0.01, opacity: 1.0, texRepeat: new THREE.Vector2(1, 1), texOffset: new THREE.Vector2(0, 0) },
  /*glsl*/`
    varying vec2 vUv;
    varying vec2 vOriginalUv;
    uniform vec2 texRepeat;
    uniform vec2 texOffset;
    void main() {
      vOriginalUv = uv;
      vUv = uv * texRepeat + texOffset;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  /*glsl*/`
    uniform sampler2D map;
    uniform float radius;
    uniform float smoothness;
    uniform float opacity;
    varying vec2 vUv;
    varying vec2 vOriginalUv;
    void main() {
      vec2 uv = vOriginalUv * 2.0 - 1.0;
      vec2 abs_uv = abs(uv);
      float dist = length(max(abs_uv - vec2(1.0 - radius), 0.0)) - radius;
      float alpha = 1.0 - smoothstep(-smoothness, 0.0, dist);
      vec4 texColor = texture2D(map, vUv);
      gl_FragColor = vec4(texColor.rgb, texColor.a * alpha * opacity);
    }
  `
);
extend({ RoundedRectMaterial });

// Accept index, planeScale. Removed onProjectLinkHover, onResumeCarousel.
function ProjectPlane({ project, position, index, onPlaneClick, isFocused, anyProjectFocused, onDeselect }) {
  const groupRef = useRef();
  const materialRef = useRef();
  const aspectRatio = 16 / 9;
  const initialRepeatX = 1 / aspectRatio;
  const initialOffsetX = (1 - initialRepeatX) / 2;
  const [hovered, setHovered] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const videoRef = useRef(null);
  const [texture, setTexture] = useState(null);
  const posterImageUrl = project.fields.poster?.fields?.file?.url;
  const videoUrl = project.fields.video?.fields?.file?.url;

  useEffect(() => {
    let videoElement; let currentTexture; let onCanPlayHandler = null;

    const setupTexture = (tex) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      setTexture(tex);
      setIsLoaded(true);
    };

    if (videoUrl) {
      videoElement = document.createElement('video'); videoRef.current = videoElement;
      videoElement.src = videoUrl; videoElement.crossOrigin = 'anonymous'; videoElement.loop = true; videoElement.muted = true; videoElement.playsInline = true;
      onCanPlayHandler = () => {
        if (videoElement) {
          currentTexture = new THREE.VideoTexture(videoElement);
          setupTexture(currentTexture);
          videoElement.pause();
        }
      };
      videoElement.addEventListener('loadedmetadata', onCanPlayHandler);
      videoElement.load();
    } else if (posterImageUrl) {
      currentTexture = new THREE.TextureLoader().load(posterImageUrl, (tex) => {
        setupTexture(tex);
      }, undefined, (err) => {
        console.error('Error loading image texture:', err, posterImageUrl);
      });
    }
    return () => {
      if (videoElement && onCanPlayHandler) { videoElement.removeEventListener('loadedmetadata', onCanPlayHandler); } // Changed event
      if (videoElement) { 
        videoElement.pause(); 
        videoElement.src = ''; // Release video resource
        videoElement.load(); // Abort any ongoing loading
        videoRef.current = null; 
      }
      if (currentTexture) { currentTexture.dispose(); }
      setTexture(null); 
    };
  }, [videoUrl, posterImageUrl]);

  useEffect(() => {
    if (videoRef.current && texture instanceof THREE.VideoTexture) {
      if (isFocused) { // Still play video if focused, though focusing mechanism will change
        videoRef.current.play().catch(e => console.error("Video play failed on focus:", e, videoUrl));
      } else {
        videoRef.current.pause();
      }
    }
  }, [isFocused, texture, videoUrl]); 

  useFrame((state, delta) => {
    if (groupRef.current && texture && materialRef.current) {
      const hoverScale = 1.1;
      let targetScaleX, targetScaleY, targetScaleZ;

      if (!isLoaded) {
        targetScaleX = targetScaleY = targetScaleZ = 0;
      } else if (isFocused) {
        targetScaleX = 16 / 9;
        targetScaleY = 1;
        targetScaleZ = 1;
      } else {
        const scale = hovered && !anyProjectFocused ? hoverScale : 1.0;
        targetScaleX = scale;
        targetScaleY = scale;
        targetScaleZ = scale;
      }

      groupRef.current.scale.x = MathUtils.lerp(groupRef.current.scale.x, targetScaleX, delta * 5);
      groupRef.current.scale.y = MathUtils.lerp(groupRef.current.scale.y, targetScaleY, delta * 5);
      groupRef.current.scale.z = MathUtils.lerp(groupRef.current.scale.z, targetScaleZ, delta * 5);

      // Animate texture offset and repeat via uniforms
      const targetRepeatX = isFocused ? 1 : initialRepeatX;
      const targetOffsetX = isFocused ? 0 : initialOffsetX;

      // Apply to the material
      materialRef.current.uniforms.texRepeat.value.x = MathUtils.lerp(materialRef.current.uniforms.texRepeat.value.x, targetRepeatX, delta * 5);
      materialRef.current.uniforms.texOffset.value.x = MathUtils.lerp(materialRef.current.uniforms.texOffset.value.x, targetOffsetX, delta * 5);

      // Fade in/out logic
      const baseOpacity = isFocused || !anyProjectFocused ? 1.0 : 0.0;
      const targetOpacity = isLoaded ? baseOpacity : 0.0;
      materialRef.current.uniforms.opacity.value = MathUtils.lerp(materialRef.current.uniforms.opacity.value, targetOpacity, delta * 5);
    }
  });

  // if (isFocused) { // Log for focusing can be removed or kept if needed
  //   console.log(`ProjectPlane ${project.sys.id} IS FOCUSED.`);
  // }

  if (!texture) { return null; }

  const basePlaneSize = 4.5; // Match the geometry args

  return (
    <Billboard position={position}>
      <group
        ref={groupRef}
        scale={[0, 0, 0]}
        onPointerOver={(event) => { event.stopPropagation(); setHovered(true); }}
        onPointerOut={(event) => {
          event.stopPropagation();
          setHovered(false);
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (isFocused) {
            onDeselect();
          } else if (onPlaneClick && !anyProjectFocused) {
            onPlaneClick();
          }
        }}
      >
        {/* Geometry size remains constant, scale is applied to the group */}
        <mesh name="front-plane">
          <planeGeometry args={[basePlaneSize, basePlaneSize]} />
          <roundedRectMaterial
            key={texture.uuid}
            ref={materialRef}
            map={texture}
            radius={0.15}
            smoothness={0.01}
            transparent={true}
            toneMapped={false}
            opacity={1.0}
            texRepeat={[initialRepeatX, 1]}
            texOffset={[initialOffsetX, 0]}
          />
        </mesh>
        {/* "GO TO FULL PROJECT" link removed from here */}
        {/* Debug angle display REMOVED */}
      </group>
    </Billboard>
  );
}
export default ProjectPlane;
