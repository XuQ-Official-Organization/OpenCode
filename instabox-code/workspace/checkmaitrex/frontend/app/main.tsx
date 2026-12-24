
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import * as THREE from 'three'

import App from './App'
import ErrorBoundary from './ErrorBoundary'
import { applyGlassQuality } from '../shared/components/glass/glassQuality'
import checkmaitrexLogo from '../shared/assets/logos/CheckmaitreX-App-Logo.png'

import '../shared/styles/global.css'
import '../shared/styles/liquid-glass.css'

function createLoadingScene() {
  const container = document.getElementById('loader-scene')
  const logo = document.getElementById('loader-logo') as HTMLImageElement | null

  if (logo) {
    logo.src = checkmaitrexLogo
  }

  if (!container) {
    return () => {}
  }

  let renderer: THREE.WebGLRenderer

  try {
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      powerPreference: 'low-power',
    })
  } catch {
    return () => {}
  }

  const scene = new THREE.Scene()

  const camera = new THREE.PerspectiveCamera(
    38,
    1,
    0.1,
    100,
  )

  camera.position.set(0, 0.12, 4.4)

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, 1.5),
  )

  renderer.setSize(
    container.clientWidth,
    container.clientHeight,
    false,
  )

  renderer.setClearColor(0x000000, 0)

  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15

  container.appendChild(renderer.domElement)

  // Materials

  const goldMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xd9b45b,
    metalness: 0.88,
    roughness: 0.2,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
  })

  const brightGoldMaterial = new THREE.MeshStandardMaterial({
    color: 0xf0d48a,
    metalness: 0.9,
    roughness: 0.18,
  })

  const darkGoldMaterial = new THREE.MeshStandardMaterial({
    color: 0x8d682b,
    metalness: 0.9,
    roughness: 0.3,
  })

  // Main chess king

  const chessPiece = new THREE.Group()

  const kingProfile = [
    new THREE.Vector2(0.00, -0.75),
    new THREE.Vector2(0.34, -0.75),
    new THREE.Vector2(0.43, -0.60),
    new THREE.Vector2(0.36, -0.48),
    new THREE.Vector2(0.22, -0.34),
    new THREE.Vector2(0.17, -0.12),
    new THREE.Vector2(0.26, 0.12),
    new THREE.Vector2(0.22, 0.30),
    new THREE.Vector2(0.14, 0.43),
    new THREE.Vector2(0.14, 0.55),
    new THREE.Vector2(0.25, 0.55),
    new THREE.Vector2(0.25, 0.65),
    new THREE.Vector2(0.13, 0.65),
    new THREE.Vector2(0.13, 0.78),
    new THREE.Vector2(0.00, 0.78),
  ]

  const kingGeometry = new THREE.LatheGeometry(
    kingProfile,
    48,
  )

  const king = new THREE.Mesh(
    kingGeometry,
    goldMaterial,
  )

  chessPiece.add(king)

  // King cross

  const verticalCross = new THREE.Mesh(
    new THREE.BoxGeometry(0.075, 0.29, 0.075),
    brightGoldMaterial,
  )

  verticalCross.position.y = 0.91

  const horizontalCross = new THREE.Mesh(
    new THREE.BoxGeometry(0.25, 0.075, 0.075),
    brightGoldMaterial,
  )

  horizontalCross.position.y = 0.91

  chessPiece.add(verticalCross)
  chessPiece.add(horizontalCross)

  // Decorative crown detail

  const crownRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.145, 0.018, 8, 40),
    brightGoldMaterial,
  )

  crownRing.position.y = 0.48
  crownRing.rotation.x = Math.PI / 2

  chessPiece.add(crownRing)

  // King pedestal

  const pedestalBase = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.43,
      0.48,
      0.12,
      48,
    ),
    darkGoldMaterial,
  )

  pedestalBase.position.y = -0.79

  const pedestalTop = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.32,
      0.39,
      0.10,
      48,
    ),
    brightGoldMaterial,
  )

  pedestalTop.position.y = -0.68

  chessPiece.add(pedestalBase)
  chessPiece.add(pedestalTop)

  // Orbital rings

  const orbitalSystem = new THREE.Group()

  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(
      1.38,
      0.012,
      8,
      100,
    ),
    darkGoldMaterial,
  )

  outerRing.rotation.x = Math.PI / 2.5
  outerRing.rotation.y = Math.PI / 5

  const middleRing = new THREE.Mesh(
    new THREE.TorusGeometry(
      1.17,
      0.009,
      8,
      100,
    ),
    brightGoldMaterial,
  )

  middleRing.rotation.x = Math.PI / 2
  middleRing.rotation.y = -Math.PI / 3

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(
      0.98,
      0.007,
      8,
      100,
    ),
    darkGoldMaterial,
  )

  innerRing.rotation.x = Math.PI / 3
  innerRing.rotation.y = Math.PI / 4

  orbitalSystem.add(outerRing)
  orbitalSystem.add(middleRing)
  orbitalSystem.add(innerRing)

  // Small orbital accents

  const accentGeometry = new THREE.SphereGeometry(
    0.035,
    12,
    12,
  )

  const accentOne = new THREE.Mesh(
    accentGeometry,
    brightGoldMaterial,
  )

  const accentTwo = new THREE.Mesh(
    accentGeometry,
    brightGoldMaterial,
  )

  accentOne.position.set(1.38, 0.15, 0)
  accentTwo.position.set(-1.2, -0.25, 0.1)

  orbitalSystem.add(accentOne)
  orbitalSystem.add(accentTwo)

  scene.add(chessPiece)
  scene.add(orbitalSystem)

  // Floating particle field

  const particleCount = 180
  const particlePositions = new Float32Array(
    particleCount * 3,
  )

  const particleSpeeds = new Float32Array(
    particleCount,
  )

  for (let i = 0; i < particleCount; i++) {
    particlePositions[i * 3] =
      (Math.random() - 0.5) * 5

    particlePositions[i * 3 + 1] =
      (Math.random() - 0.5) * 5

    particlePositions[i * 3 + 2] =
      (Math.random() - 0.5) * 2

    particleSpeeds[i] =
      0.15 + Math.random() * 0.35
  }

  const particleGeometry = new THREE.BufferGeometry()

  particleGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      particlePositions,
      3,
    ),
  )

  const particleMaterial = new THREE.PointsMaterial({
    color: 0xd9b45b,
    size: 0.025,
    transparent: true,
    opacity: 0.65,
    sizeAttenuation: true,
    depthWrite: false,
  })

  const particles = new THREE.Points(
    particleGeometry,
    particleMaterial,
  )

  scene.add(particles)

  // Lighting

  const ambientLight = new THREE.AmbientLight(
    0xffffff,
    1.15,
  )

  const mainGoldLight = new THREE.PointLight(
    0xf0d48a,
    3.2,
    12,
  )

  mainGoldLight.position.set(2.5, 2.5, 3)

  const secondaryGoldLight = new THREE.PointLight(
    0x9b702d,
    2,
    10,
  )

  secondaryGoldLight.position.set(-2.5, -1.5, 2)

  const rimLight = new THREE.PointLight(
    0x8f1823,
    1.4,
    8,
  )

  rimLight.position.set(0, -2, -2)

  scene.add(ambientLight)
  scene.add(mainGoldLight)
  scene.add(secondaryGoldLight)
  scene.add(rimLight)

  // Responsive sizing

  const resizeScene = () => {
    const width = container.clientWidth
    const height = container.clientHeight

    if (!width || !height) return

    camera.aspect = width / height
    camera.updateProjectionMatrix()

    renderer.setSize(width, height, false)
  }

  window.addEventListener('resize', resizeScene)

  // ResizeObserver is unavailable in some older Android WebViews.
  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(resizeScene)
      : null
  resizeObserver?.observe(container)

  // Animation

  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const clock = new THREE.Clock()

  let animationFrame = 0
  let active = true

  const animate = () => {
    if (!active) return

    const delta = Math.min(clock.getDelta(), 0.05)
    const elapsed = clock.elapsedTime

    chessPiece.rotation.y += delta * 0.48

    chessPiece.position.y =
      Math.sin(elapsed * 1.2) * 0.045

    orbitalSystem.rotation.y += delta * 0.12
    orbitalSystem.rotation.z += delta * 0.08

    outerRing.rotation.z += delta * 0.05
    middleRing.rotation.z -= delta * 0.08
    innerRing.rotation.z += delta * 0.11

    particles.rotation.y += delta * 0.025

    const positions = particleGeometry.attributes
      .position as THREE.BufferAttribute

    for (let i = 0; i < particleCount; i++) {
      const index = i * 3 + 1

      positions.array[index] +=
        particleSpeeds[i] * delta * 0.12

      if (positions.array[index] > 2.5) {
        positions.array[index] = -2.5
      }
    }

    positions.needsUpdate = true

    renderer.render(scene, camera)

    animationFrame = window.requestAnimationFrame(animate)
  }

  if (reducedMotion) {
    renderer.render(scene, camera)
  } else {
    animate()
  }

  // Resource cleanup

  return () => {
    active = false

    window.cancelAnimationFrame(animationFrame)

    window.removeEventListener('resize', resizeScene)
    resizeObserver?.disconnect()

    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose()

        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material]

        materials.forEach((material) => {
          material.dispose()
        })
      }
    })

    particleGeometry.dispose()
    particleMaterial.dispose()

    renderer.dispose()
    renderer.domElement.remove()
  }
}

// Loading duration: previously this escalated from 1s to 10s across visits
// (stored attempt counter), which made the production app appear permanently
// stuck on the splash screen. The app itself initializes in well under a
// second, so keep only a short brand moment.

function getLoadingDurationSeconds() {
  return 0.9
}

// The 3D loader is decorative. It must never be able to prevent the real
// application from starting, so any failure while building the scene
// (no WebGL, context loss, old WebView, ...) falls back to a no-op cleanup.
let stopLoadingScene: () => void = () => {}
try {
  stopLoadingScene = createLoadingScene()
} catch {
  stopLoadingScene = () => {}
}
const loadingDuration = getLoadingDurationSeconds()

// Apply the persisted/system theme before first paint of the app shell.
try {
  const savedTheme = window.localStorage.getItem('cx-theme')
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches
  document.documentElement.dataset.theme =
    savedTheme === 'light' || savedTheme === 'dark'
      ? savedTheme
      : prefersLight
        ? 'light'
        : 'dark'
  if (window.localStorage.getItem('cx-motion') === 'reduced') {
    document.documentElement.dataset.motion = 'reduced'
  }
} catch {
  document.documentElement.dataset.theme = 'dark'
}

// Device-capability glass quality tier (low/medium/high) for <html>.
applyGlassQuality()

// Startup application

function StartupApp() {
  useEffect(() => {
    const loader = document.getElementById('app-loader')
    let cleanupTimer: number | undefined

    const loadingTimer = window.setTimeout(() => {
      loader?.classList.add('is-hidden')

      cleanupTimer = window.setTimeout(() => {
        loader?.remove()
        stopLoadingScene()
      }, 650)
    }, loadingDuration * 1000)

    return () => {
      window.clearTimeout(loadingTimer)
      if (cleanupTimer !== undefined) {
        window.clearTimeout(cleanupTimer)
      }
    }
  }, [])

  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  )
}

// Render application (guarded: a missing #root must not trap the loader)

const rootElement = document.getElementById('root')

if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <StartupApp />
    </StrictMode>,
  )
} else {
  document.getElementById('app-loader')?.classList.add('is-hidden')
}
