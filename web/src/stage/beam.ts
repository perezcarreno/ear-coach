import * as THREE from 'three';

const VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vAlong;
  void main() {
    vec4 seen = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-seen.xyz);
    vAlong = uv.y;
    gl_Position = projectionMatrix * seen;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 tint;
  uniform float strength;
  uniform float time;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vAlong;
  void main() {
    float core = pow(abs(dot(normalize(vNormal), normalize(vView))), 1.7); // thick in the middle, thin at the edges
    float fall = mix(0.1, 1.0, pow(clamp(vAlong, 0.0, 1.0), 1.6)); // brightest at the lamp. Clamped: a power of a negative number is not a number, and bloom would spread it over the whole picture
    float haze = 0.86 + 0.14 * sin(vAlong * 21.0 - time * 0.8 + gl_FragCoord.x * 0.013);
    gl_FragColor = vec4(tint * strength * core * fall * haze, 1.0);
  }
`;

/** The look of a beam of light in stage haze: a soft cone that drifts a little, added on top of what is behind it. */
export function beamMaterial(tint: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { tint: { value: tint }, strength: { value: 0 }, time: { value: 0 } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
