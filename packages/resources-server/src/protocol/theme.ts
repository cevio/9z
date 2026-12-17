export function primaryTextColor(color: string): '#ffffff' | '#000000' {
  const rgb = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16) / 255)
  const linear = rgb.map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
  return luminance > 0.179 ? '#000000' : '#ffffff'
}

export function resourcePresentationColors(primary: string) {
  let solid = primary
  for (let step = 1; step <= 20 && primaryTextColor(solid) !== '#ffffff'; step++) {
    solid =
      '#' +
      [1, 3, 5]
        .map(offset =>
          Math.round(parseInt(primary.slice(offset, offset + 2), 16) * (1 - step / 20))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
  }
  function mix(base: string, weight: number) {
    return (
      '#' +
      [1, 3, 5]
        .map(offset =>
          Math.round(
            parseInt(primary.slice(offset, offset + 2), 16) * weight +
              parseInt(base.slice(offset, offset + 2), 16) * (1 - weight),
          )
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  }
  return {
    primary: solid,
    hero: mix('#feffff', 0.12),
    active: mix('#fffcff', 0.125),
    icon: mix('#fffeff', 0.09),
  }
}
