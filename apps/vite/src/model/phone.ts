/**
 * Phone battery care in the cold. This is guidance from the air temperature, not a
 * measurement: a browser cannot read a phone's battery temperature, and the phone's
 * temperature says nothing about your skin. Phone makers rate lithium-ion phones for
 * roughly 0–35 °C ambient, and capacity drops and sudden shutoffs get common below that.
 */
export type PhoneRisk = 'fine' | 'drains' | 'shutoff' | 'likely';

export interface PhoneCare {
  risk: PhoneRisk;
  title: string;
  tips: string[];
}

export function phoneCare(airC: number): PhoneCare {
  if (airC >= 5) {
    return { risk: 'fine', title: 'Your phone is fine at this temperature', tips: ['Charge it before you go. A phone you cannot call from is the real emergency.'] };
  }
  if (airC >= -5) {
    return {
      risk: 'drains',
      title: 'Expect the battery to drain faster',
      tips: ['Carry it in an inside pocket, not your hand or a bag.', 'Start with a full charge.'],
    };
  }
  if (airC >= -15) {
    return {
      risk: 'shutoff',
      title: 'The phone may shut off with charge left',
      tips: [
        'Keep it in an inside pocket against your body and take it out only to use it.',
        'If it shuts off, warm it inside your jacket for a few minutes before pressing power.',
        'Bring a small battery bank and keep that warm too.',
      ],
    };
  }
  return {
    risk: 'likely',
    title: 'Outside your body, the phone will likely shut off',
    tips: [
      'Keep it against your body at all times and use it for short calls only.',
      'Tell someone where you are and when you expect to be back before you go.',
      'Do not charge a frozen phone. Warm it first.',
    ],
  };
}
