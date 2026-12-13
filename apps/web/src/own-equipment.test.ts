import { describe, expect, it } from 'vitest';
import { equipmentName, matchEquipment } from './own-equipment';

const LIST = [
  { id: 'deye-sun-8k-sg05lp1', brand: 'Deye', model: 'Deye SUN-8K-SG05LP1-EU-AM2-P 8 kW' },
  { id: 'deye-sun-12k-sg01lp1', brand: 'Deye', model: 'Deye SUN-12K-SG01LP1-EU 12 kW' },
  { id: 'deye-sun-12k-sg01lp1-am3', brand: 'Deye', model: 'Deye SUN-12K-SG01LP1-EU-AM3 12 kW' },
  { id: 'dyness-powerbrick-plus', brand: 'Dyness', model: 'Dyness PowerBrick Plus 16.08 kWh (314 Ah) 51.2 V IP65' },
  { id: 'goodwe', brand: 'GoodWe', model: 'GW12K-ES-C10' },
];

describe('matching typed equipment to what the app knows', () => {
  it('finds a model however it is typed', () => {
    expect(matchEquipment('deye 8kw', LIST).map((x) => x.id)).toEqual(['deye-sun-8k-sg05lp1']);
    expect(matchEquipment('Deye SUN-12K-SG01LP1', LIST).map((x) => x.id)).toEqual(['deye-sun-12k-sg01lp1', 'deye-sun-12k-sg01lp1-am3']);
    expect(matchEquipment('Dyness PowerBrick Plus', LIST)[0]?.id).toBe('dyness-powerbrick-plus');
    expect(matchEquipment('goodwe gw12k', LIST)[0]?.id).toBe('goodwe');
  });
  it('the full model code typed comes first', () => {
    expect(matchEquipment('SUN-12K-SG01LP1-EU-AM3', LIST)[0]?.id).toBe('deye-sun-12k-sg01lp1-am3');
  });
  it('nothing for an unknown model or only filler words', () => {
    expect(matchEquipment('Luxpower SNA 6000', LIST)).toEqual([]);
    expect(matchEquipment('inverter', LIST)).toEqual([]);
  });
  it('names without the brand twice', () => {
    expect(equipmentName(LIST[0]!)).toBe('Deye SUN-8K-SG05LP1-EU-AM2-P 8 kW');
    expect(equipmentName(LIST[4]!)).toBe('GoodWe GW12K-ES-C10');
  });
});
