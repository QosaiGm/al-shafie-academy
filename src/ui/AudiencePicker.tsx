import type { ChangeEvent } from 'react'

export type AudienceKey = 'scientific_inside_gaza'|'scientific_outside_gaza'|'literary_inside_gaza'|'literary_outside_gaza'
export const allAudiences:AudienceKey[]=['scientific_inside_gaza','scientific_outside_gaza','literary_inside_gaza','literary_outside_gaza']
export const audienceLabels:Record<AudienceKey,string>={
  scientific_inside_gaza:'علمي · داخل غزة',
  scientific_outside_gaza:'علمي · خارج غزة',
  literary_inside_gaza:'أدبي · داخل غزة',
  literary_outside_gaza:'أدبي · خارج غزة',
}
export function audienceLabel(value:string){return audienceLabels[value as AudienceKey]??value}

export function AudiencePicker({value,onChange}:{value:AudienceKey[];onChange:(audiences:AudienceKey[])=>void}){
  function toggle(event:ChangeEvent<HTMLInputElement>,audience:AudienceKey){
    onChange(event.target.checked?[...new Set([...value,audience])]:value.filter(item=>item!==audience))
  }
  return <fieldset className="audience-picker">
    <legend>الفروع والمناطق المستهدفة</legend>
    <p>اختر مجموعة واحدة أو أكثر ليظهر المحتوى لها فقط.</p>
    <div className="audience-picker-grid">{allAudiences.map(audience=><label key={audience} className={value.includes(audience)?'selected':''}>
      <input type="checkbox" checked={value.includes(audience)} onChange={event=>toggle(event,audience)}/>
      <span>{audienceLabels[audience]}</span>
    </label>)}</div>
  </fieldset>
}

