import * as THREE from 'three';
import { Season, VisualStyle, Weather } from '../types/wuhan';

const seasons: Record<Season, THREE.Vector4> = {
  spring: new THREE.Vector4(1, 0, 0, 0),
  summer: new THREE.Vector4(0, 1, 0, 0),
  autumn: new THREE.Vector4(0, 0, 1, 0),
  winter: new THREE.Vector4(0, 0, 0, 1),
};

/** Shared by all materials, including tiles that arrive midway through a transition. */
export class Climate {
  public weather: Weather = 'clear';
  public season: Season = 'spring';
  public style: VisualStyle = 'realistic';
  public readonly uniforms = {
    uRain: { value: 0 },
    uSnow: { value: 0 },
    uSeason: { value: seasons.spring.clone() },
    uClimateTime: { value: 0 },
    uStyleFactor: { value: 0 },
    uIndustrialFactor: { value: 0 },
    uCyberpunkFactor: { value: 0 },
  };

  public setWeather(weather: Weather, instant = false): void {
    this.weather = weather;
    if (instant) this.blendWeather(1);
  }

  public setSeason(season: Season, instant = false): void {
    this.season = season;
    if (instant) this.uniforms.uSeason.value.copy(seasons[season]);
  }

  public setStyle(style: VisualStyle, instant = false): void {
    this.style = style;
    if (instant) {
      this.uniforms.uStyleFactor.value = Number(style === 'solarpunk');
      this.uniforms.uIndustrialFactor.value = Number(style === 'industrial');
      this.uniforms.uCyberpunkFactor.value = Number(style === 'cyberpunk');
    }
  }

  private blendWeather(k: number): void {
    const { uRain, uSnow } = this.uniforms;
    const approach = (current: number, target: number) =>
      Math.abs(current - target) < 0.001 ? target : THREE.MathUtils.lerp(current, target, k);
    uRain.value = approach(uRain.value, Number(this.weather === 'rain'));
    uSnow.value = approach(uSnow.value, Number(this.weather === 'snow'));
  }

  private blendStyle(k: number): void {
    const approach = (current: number, target: number) =>
      Math.abs(current - target) < 0.001 ? target : THREE.MathUtils.lerp(current, target, k);
    this.uniforms.uStyleFactor.value = approach(
      this.uniforms.uStyleFactor.value,
      Number(this.style === 'solarpunk')
    );
    this.uniforms.uIndustrialFactor.value = approach(
      this.uniforms.uIndustrialFactor.value,
      Number(this.style === 'industrial')
    );
    this.uniforms.uCyberpunkFactor.value = approach(
      this.uniforms.uCyberpunkFactor.value,
      Number(this.style === 'cyberpunk')
    );
  }

  public update(dt: number, elapsed: number): void {
    this.uniforms.uClimateTime.value = elapsed;
    this.blendWeather(1 - Math.exp(-dt * 2.2));
    this.blendStyle(1 - Math.exp(-dt * 2.8));
    this.uniforms.uSeason.value.lerp(seasons[this.season], 1 - Math.exp(-dt * 2.6));
  }
}
