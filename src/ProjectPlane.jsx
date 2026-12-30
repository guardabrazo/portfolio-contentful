import React, { useMemo, useRef, useState, useEffect, useLayoutEffect } from 'react';
import { useLoader, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import { Billboard, Html, shaderMaterial } from '@react-three/drei';
import { extend } from '@react-three/fiber';

const RoundedRectMaterial = shaderMaterial(
  { uTexture: null, radius: 0.15, smoothness: 0.01, opacity: 1.0, texRepeat: new THREE.Vector2(1, 1), texOffset: new THREE.Vector2(0, 0) },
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
    uniform sampler2D uTexture;
    uniform float radius;
    uniform float smoothness;
    uniform float opacity;
    varying vec2 vUv;
    varying vec2 vOriginalUv;
    void main() {
      vec2 uv = vOriginalUv * 2.0 - 1.0;
      vec2 abs_uv = abs(uv);
      float alpha = 1.0;
      if (radius > 0.0001) {
        vec2 q = abs_uv - vec2(1.0 - radius);
        float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
        alpha = 1.0 - smoothstep(-smoothness, 0.0, dist);
      }
      vec4 texColor = texture2D(uTexture, vUv);
      gl_FragColor = vec4(texColor.rgb, alpha * opacity);
    }
  `
);
extend({ RoundedRectMaterial });

const getOptimizedPosterUrl = (url) => {
  if (!url) return null;
  const fullUrl = url.startsWith('//') ? `https:${url}` : url;
  if (fullUrl.includes('images.ctfassets.net')) {
    const separator = fullUrl.includes('?') ? '&' : '?';
    return `${fullUrl}${separator}w=900&fm=webp&q=80`;
  }
  return fullUrl;
};

// Accept index, planeScale. Removed onProjectLinkHover, onResumeCarousel.
function ProjectPlane({ project, position, index, onPlaneClick, isFocused, anyProjectFocused, onDeselect }) {
  const groupRef = useRef();
  const materialRef = useRef();
  const [mediaAspect, setMediaAspect] = useState(16 / 9);
  const [hovered, setHovered] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const videoRef = useRef(null);
  const videoTextureRef = useRef(null);
  const [texture, setTexture] = useState(null);
  const posterImageUrl = project.fields.poster?.fields?.file?.url;
  const videoUrl = project.fields.video?.fields?.file?.url;
  const optimizedPosterUrl = useMemo(() => getOptimizedPosterUrl(posterImageUrl), [posterImageUrl]);

  // 1. Fast initial load: load optimized poster image first (or metadata-only video if no poster exists)
  useEffect(() => {
    let isMounted = true;
    let posterTexture = null;
    let fallbackVideo = null;
    let onLoadedData = null;

    const applyTexture = (tex, aspect) => {
      if (!isMounted) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      if (aspect && Number.isFinite(aspect) && aspect > 0) {
        setMediaAspect(aspect);
      }
      setTexture(tex);
      setIsLoaded(true);
    };

    if (optimizedPosterUrl) {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      posterTexture = loader.load(
        optimizedPosterUrl,
        (tex) => {
          const img = tex.image;
          const aspect = img?.width && img?.height ? img.width / img.height : 16 / 9;
          applyTexture(tex, aspect);
        },
        undefined,
        (err) => {
          console.error('Error loading poster texture:', err, optimizedPosterUrl);
        }
      );
    } else if (videoUrl) {
      fallbackVideo = document.createElement('video');
      videoRef.current = fallbackVideo;
      fallbackVideo.src = `${videoUrl}#t=0.001`;
      fallbackVideo.crossOrigin = 'anonymous';
      fallbackVideo.preload = 'metadata';
      fallbackVideo.loop = true;
      fallbackVideo.muted = true;
      fallbackVideo.playsInline = true;
      onLoadedData = () => {
        if (!fallbackVideo || !isMounted) return;
        const vidTex = new THREE.VideoTexture(fallbackVideo);
        videoTextureRef.current = vidTex;
        const aspect = fallbackVideo.videoWidth && fallbackVideo.videoHeight
          ? fallbackVideo.videoWidth / fallbackVideo.videoHeight
          : 16 / 9;
        applyTexture(vidTex, aspect);
        fallbackVideo.pause();
      };
      fallbackVideo.addEventListener('loadeddata', onLoadedData);
      fallbackVideo.load();
    }

    return () => {
      isMounted = false;
      if (posterTexture) posterTexture.dispose();
      if (fallbackVideo && onLoadedData) {
        fallbackVideo.removeEventListener('loadeddata', onLoadedData);
      }
      if (fallbackVideo) {
        fallbackVideo.pause();
        fallbackVideo.src = '';
        fallbackVideo.load();
        if (videoRef.current === fallbackVideo) videoRef.current = null;
      }
    };
  }, [optimizedPosterUrl, videoUrl]);

  const isFocusedRef = useRef(isFocused);
  useEffect(() => {
    isFocusedRef.current = isFocused;
  }, [isFocused]);

  const hasInitializedRef = useRef(false);

  const playAndSwapToVideo = (videoEl) => {
    const swapWhenFrameReady = () => {
      if (videoRef.current !== videoEl || !isFocusedRef.current) return;
      if (!videoTextureRef.current) {
        const vidTex = new THREE.VideoTexture(videoEl);
        vidTex.colorSpace = THREE.NoColorSpace;
        vidTex.wrapS = THREE.ClampToEdgeWrapping;
        vidTex.wrapT = THREE.ClampToEdgeWrapping;
        videoTextureRef.current = vidTex;
      }
      videoTextureRef.current.needsUpdate = true;
      if (materialRef.current) {
        materialRef.current.uniforms.uTexture.value = videoTextureRef.current;
      }
    };

    videoEl
      .play()
      .then(() => {
        if (videoRef.current !== videoEl || !isFocusedRef.current) return;
        if (typeof videoEl.requestVideoFrameCallback === 'function') {
          videoEl.requestVideoFrameCallback(swapWhenFrameReady);
        } else {
          requestAnimationFrame(swapWhenFrameReady);
        }
      })
      .catch((e) => console.error('Video play failed on focus:', e, videoUrl));
  };

  // 2. Lazy-load video only when hovered (prefetch) or focused (play)
  useEffect(() => {
    if (!videoUrl || !optimizedPosterUrl) return;
    if (!hovered && !isFocused) return;
    if (videoRef.current) return; // Already created

    const videoEl = document.createElement('video');
    videoEl.src = videoUrl;
    videoEl.crossOrigin = 'anonymous';
    videoEl.preload = 'auto';
    videoEl.loop = true;
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoRef.current = videoEl;

    const handleCanPlay = () => {
      if (videoRef.current !== videoEl) return; // Unmounted
      if (videoEl.videoWidth && videoEl.videoHeight) {
        setMediaAspect(videoEl.videoWidth / videoEl.videoHeight);
      }
      if (isFocusedRef.current) {
        playAndSwapToVideo(videoEl);
      }
    };

    videoEl.addEventListener('canplay', handleCanPlay, { once: true });
    videoEl.load();
  }, [hovered, isFocused, videoUrl, optimizedPosterUrl]);

  // Clean up lazy-loaded video on unmount
  useEffect(() => {
    return () => {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.src = '';
        videoRef.current.load();
        videoRef.current = null;
      }
      if (videoTextureRef.current) {
        videoTextureRef.current.dispose();
        videoTextureRef.current = null;
      }
    };
  }, []);

  // 3. Play/pause video and swap texture on focus change
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (isFocused) {
      if (videoEl.readyState >= 2) {
        playAndSwapToVideo(videoEl);
      }
    } else {
      videoEl.pause();
    }
  }, [isFocused, videoUrl]);

  // Compute square-crop UV repeat/offset for the unfocused thumbnail state
  const { initialRepeatX, initialOffsetX, initialRepeatY, initialOffsetY } = useMemo(() => {
    if (mediaAspect >= 1) {
      const repeatX = 1 / mediaAspect;
      return {
        initialRepeatX: repeatX,
        initialOffsetX: (1 - repeatX) / 2,
        initialRepeatY: 1,
        initialOffsetY: 0,
      };
    } else {
      const repeatY = mediaAspect;
      return {
        initialRepeatX: 1,
        initialOffsetX: 0,
        initialRepeatY: repeatY,
        initialOffsetY: (1 - repeatY) / 2,
      };
    }
  }, [mediaAspect]);

  // Initialize scale and shader uniforms ONCE on mount so re-renders never reset animated values
  useLayoutEffect(() => {
    if (!texture || hasInitializedRef.current) return;
    if (groupRef.current) {
      groupRef.current.scale.set(0, 0, 0);
    }
    if (materialRef.current) {
      materialRef.current.uniforms.uTexture.value = texture;
      materialRef.current.uniforms.radius.value = 0.15;
      materialRef.current.uniforms.opacity.value = 0.0;
      materialRef.current.uniforms.texRepeat.value.set(initialRepeatX, initialRepeatY);
      materialRef.current.uniforms.texOffset.value.set(initialOffsetX, initialOffsetY);
    }
    hasInitializedRef.current = true;
  }, [texture, initialRepeatX, initialRepeatY, initialOffsetX, initialOffsetY]);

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
      const targetRepeatY = isFocused ? 1 : initialRepeatY;
      const targetOffsetY = isFocused ? 0 : initialOffsetY;

      materialRef.current.uniforms.texRepeat.value.x = MathUtils.lerp(materialRef.current.uniforms.texRepeat.value.x, targetRepeatX, delta * 5);
      materialRef.current.uniforms.texOffset.value.x = MathUtils.lerp(materialRef.current.uniforms.texOffset.value.x, targetOffsetX, delta * 5);
      materialRef.current.uniforms.texRepeat.value.y = MathUtils.lerp(materialRef.current.uniforms.texRepeat.value.y, targetRepeatY, delta * 5);
      materialRef.current.uniforms.texOffset.value.y = MathUtils.lerp(materialRef.current.uniforms.texOffset.value.y, targetOffsetY, delta * 5);

      // Remove rounded corners when focused fullscreen so corners never show white borders
      const targetRadius = isFocused ? 0.0 : 0.15;
      materialRef.current.uniforms.radius.value = MathUtils.lerp(materialRef.current.uniforms.radius.value, targetRadius, delta * 6);

      // Fade in/out logic
      const baseOpacity = isFocused || !anyProjectFocused ? 1.0 : 0.0;
      const targetOpacity = isLoaded ? baseOpacity : 0.0;
      materialRef.current.uniforms.opacity.value = MathUtils.lerp(materialRef.current.uniforms.opacity.value, targetOpacity, delta * 5);
    }
  });

  if (!texture) { return null; }

  const basePlaneSize = 4.5; // Match the geometry args

  return (
    <Billboard position={position}>
      <group
        ref={groupRef}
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
            ref={materialRef}
            transparent={true}
            toneMapped={false}
          />
        </mesh>
      </group>
    </Billboard>
  );
}
export default ProjectPlane;
