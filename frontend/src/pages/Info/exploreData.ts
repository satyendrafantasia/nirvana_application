/** Cities and treatment guides for the explore pages. Plain data, so the SEO build can read it too. */
export const CITIES: { slug: string; name: string; search: string }[] = [
  { slug: 'delhi', name: 'Delhi', search: 'Delhi' },
  { slug: 'gurugram', name: 'Gurugram', search: 'Gurugram' },
  { slug: 'noida', name: 'Noida', search: 'Noida' },
  { slug: 'greater-noida', name: 'Greater Noida', search: 'Greater Noida' },
  { slug: 'mumbai', name: 'Mumbai', search: 'Mumbai' },
  { slug: 'bengaluru', name: 'Bengaluru', search: 'Bengaluru' },
  { slug: 'hyderabad', name: 'Hyderabad', search: 'Hyderabad' },
  { slug: 'pune', name: 'Pune', search: 'Pune' },
  { slug: 'chennai', name: 'Chennai', search: 'Chennai' },
  { slug: 'kolkata', name: 'Kolkata', search: 'Kolkata' },
  { slug: 'jaipur', name: 'Jaipur', search: 'Jaipur' },
  { slug: 'chandigarh', name: 'Chandigarh', search: 'Chandigarh' }
];

/** Plain-language guides to common treatments. General descriptions, not medical advice. */
export const TREATMENTS: { slug: string; name: string; search: string; short: string; about: string; goodFor: string[]; tips: string }[] = [
  {
    slug: 'swedish-massage', name: 'Swedish Massage', search: 'Swedish',
    short: 'Long, flowing strokes for all-over relaxation.',
    about: 'A classic full-body massage using long gliding strokes, kneading and gentle circular movements with oil. Pressure is usually light to medium, which makes it a good first massage.',
    goodFor: ['Relaxing after a busy week', 'A first spa visit', 'Gentle, all-over tension'],
    tips: 'Tell your therapist if you would like lighter or firmer pressure at any point.'
  },
  {
    slug: 'deep-tissue-massage', name: 'Deep Tissue Massage', search: 'Deep Tissue',
    short: 'Slow, firm pressure for deeper tension.',
    about: 'Slower, firmer strokes that work into deeper layers of muscle, often focusing on the back, neck and shoulders. It can feel intense in places, and you may feel a little tender the next day.',
    goodFor: ['Tight shoulders and back', 'People who prefer firm pressure', 'Regular massage-goers'],
    tips: 'Drink water afterwards, and let your therapist know about any injuries or conditions before you start.'
  },
  {
    slug: 'aromatherapy-massage', name: 'Aromatherapy Massage', search: 'Aromatherapy',
    short: 'A soothing massage with scented essential oils.',
    about: 'A gentle to medium massage using oils blended with essential oils such as lavender, eucalyptus or citrus, chosen to help you relax or feel refreshed.',
    goodFor: ['Unwinding and better rest', 'A calming, sensory experience', 'Light to medium pressure'],
    tips: 'Mention any allergies or scents you dislike, so the therapist can choose a suitable blend.'
  },
  {
    slug: 'thai-massage', name: 'Thai Massage', search: 'Thai',
    short: 'Stretching and pressure, usually fully clothed.',
    about: 'A traditional technique that combines rhythmic pressure with assisted stretches. It is usually done on a mat, fully clothed in loose clothing, and often without oil.',
    goodFor: ['Feeling stiff or inflexible', 'An energising rather than sleepy massage', 'People who prefer no oil'],
    tips: 'Wear or ask for loose, comfortable clothing, and avoid a heavy meal just before.'
  },
  {
    slug: 'hot-stone-massage', name: 'Hot Stone Massage', search: 'Hot Stone',
    short: 'Warm stones to melt away tension.',
    about: 'Smooth, heated stones are placed on the body and used as an extension of the therapist’s hands. The warmth helps muscles relax, so the pressure can stay gentle.',
    goodFor: ['Cold days and tired muscles', 'Deep relaxation', 'People who like warmth'],
    tips: 'Let the therapist know straight away if any stone feels too hot.'
  },
  {
    slug: 'foot-massage', name: 'Foot Massage', search: 'Foot',
    short: 'Focused care for tired feet and legs.',
    about: 'A massage focused on the feet and lower legs, often with pressure-point techniques inspired by reflexology. Quick to fit into a day, and you stay mostly clothed.',
    goodFor: ['Long days on your feet', 'A short break', 'Pairing with another treatment'],
    tips: 'Wear clothes that roll up easily above the knee.'
  },
  {
    slug: 'head-and-shoulder-massage', name: 'Head and Shoulder Massage', search: 'Head',
    short: 'Quick relief for desk-bound shoulders.',
    about: 'A short, focused massage of the head, neck and shoulders, sometimes with oil in the hair. Ideal when screen time and posture leave you tense.',
    goodFor: ['Desk and screen tension', 'A lunchtime break', 'Short on time'],
    tips: 'If oil is used in your hair, you may want time to wash it afterwards.'
  },
  {
    slug: 'facial', name: 'Facial', search: 'Facial',
    short: 'Cleanse, refresh and care for your skin.',
    about: 'A skin treatment that usually includes cleansing, exfoliation, a mask and moisturising, often with a relaxing face and neck massage. Spas offer facials for different skin types and needs.',
    goodFor: ['A fresh, cared-for feel', 'Before an occasion', 'Regular skin care'],
    tips: 'Tell the therapist about sensitive skin, allergies or recent skin treatments.'
  },
  {
    slug: 'body-scrub', name: 'Body Scrub', search: 'Scrub',
    short: 'Exfoliation for smooth, soft skin.',
    about: 'An exfoliating treatment using salt, sugar or other natural scrubs to remove dry skin, usually followed by a rinse and a moisturising oil or lotion.',
    goodFor: ['Dry or dull skin', 'Before a holiday or event', 'Pairing with a massage'],
    tips: 'Avoid shaving or waxing just before a scrub.'
  }
];
