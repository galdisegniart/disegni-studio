// Dragon Bloom - Modular Animation, Content & Worlds Registry
// להוספת הנפשה חדשה בעתיד:
// 1. שימו את קובץ ה-.webm בתיקייה assets/dragon/
// 2. הוסיפו כאן שורה אחת בתוך DRAGON_ANIMATIONS עם category ו-sound מתאים.

window.DRAGON_CONFIG = {
  // רשימת כל ההנפשות והקשר הישיר שלהן לקטגוריה ולפרופיל קול (1:1)
  animations: {
    'idle-calm': {
      file: 'assets/dragon/idle-calm.webm',
      category: 'idle',
      loop: true,
      durationMs: 5000,
      sound: 'idle'
    },
    'idle-1': {
      file: 'assets/dragon/idle-1.webm',
      category: 'idle',
      loop: true,
      durationMs: 5000,
      sound: 'idle'
    },
    'idle-2': {
      file: 'assets/dragon/idle-2.webm',
      category: 'idle',
      loop: true,
      durationMs: 5000,
      sound: 'idle'
    },
    'walk': {
      file: 'assets/dragon/walk.webm',
      category: 'move',
      loop: true,
      durationMs: 4000,
      sound: 'walk'
    },
    'turn': {
      file: 'assets/dragon/turn.webm',
      category: 'turn',
      loop: false,
      durationMs: 2800,
      sound: 'turn'
    },
    'run-joy': {
      file: 'assets/dragon/run-joy.webm',
      category: 'run',
      loop: true,
      durationMs: 5000,
      sound: 'run'
    },
    'cheer': {
      file: 'assets/dragon/cheer.webm',
      category: 'celebrate',
      loop: false,
      durationMs: 4600,
      sound: 'cheer'
    },
    'fire-1': {
      file: 'assets/dragon/fire-1.webm',
      category: 'fire',
      loop: false,
      durationMs: 4800,
      sound: 'fire'
    },
    'fire-2': {
      file: 'assets/dragon/fire-2.webm',
      category: 'fire',
      loop: false,
      durationMs: 4800,
      sound: 'fire'
    },
    'sleep-rest': {
      file: 'assets/dragon/sleep-rest.webm',
      category: 'sleep',
      loop: true,
      durationMs: 5000,
      sound: 'sleep'
    },
    'sleep-curled': {
      file: 'assets/dragon/sleep-curled.webm',
      category: 'sleep',
      loop: true,
      durationMs: 5000,
      sound: 'sleep'
    },
    'wake': {
      file: 'assets/dragon/wake.webm',
      category: 'wake',
      loop: false,
      durationMs: 4600,
      sound: 'wake'
    }
  },

  // שלבי צמיחה של הדרקון (לפי נקודות צמיחה XP)
  stages: [
    { minXp: 0, title: 'ניצוץ צעיר', desc: 'רק התחיל לגלות את האור שבו.' },
    { minXp: 60, title: 'דרקון סקרן', desc: 'אוהב לשחק, להקשיב ולעודד.' },
    { minXp: 150, title: 'שומר הלהבה', desc: 'האש הפנימית שלו יציבה ומאירה.' },
    { minXp: 280, title: 'דרקון הפריחה', desc: 'מלא רוגע, אומץ ואור שמוקרן החוצה.' },
    { minXp: 460, title: 'אגדת האור', desc: 'חבר נפש קסום שמלווה כל מסע.' }
  ],

  // אפרימציות ומשפטים חמים בעברית לפי סיטואציה
  affirmations: {
    pet: [
      'איזה כיף שאתה כאן איתי.',
      'יש בך יותר כוח ממה שאתה חושב.',
      'מותר לך להתקדם בקצב שלך.',
      'אתה בדיוק במקום הנכון להתחיל ממנו.',
      'הלב שלך יודע את הדרך.',
      'גם צעד קטן היום הוא ניצחון אמיתי.',
      'טוב שאתה קיים בעולם הזה.',
      'מותר לנוח, מותר לטעות, מותר לצמוח.'
    ],
    feed: [
      'יאמי! פרי אור טהור!',
      'הלהבה שלי התחזקה בזכותך!',
      'תודה שדאגת לי - זכרת גם לשתות מים היום?',
      'איזה טעם של ניצוצות! עכשיו יש לי מלא כוח!'
    ],
    afterFire: [
      'פוף! הדאגה הזו הפכה לאבק כוכבים.',
      'שחררנו את זה לאוויר. נשאר רק אור.',
      'האש המיסטית שרפה את העומס. אתה קל יותר עכשיו.',
      'מחשבה אחת פחות על הכתפיים. אני גאה בך.',
      'מה שנשרף מפנה מקום לפריחה חדשה.'
    ],
    afterBreath: [
      'וואו, איזה שקט נעים יש כאן עכשיו.',
      'הנשימה שלך הרגיעה גם את הלהבה שלי.',
      'שלוש נשימות טובות משנות את כל היום.'
    ],
    afterGame: [
      'איזה זריזות! היה ממש כיף לשחק איתך!',
      'תפסנו מלא ניצוצות! אנחנו צוות מנצח!',
      'הלב שלי קופץ משמחה!'
    ],
    wake: [
      'בוקר טוב! חלמתי על כוכבים ופריחה.',
      'התמתחתי ואני מוכן לעוד רגע טוב ביחד!',
      'איזה כיף שהערת אותי בעדינות.'
    ],
    sleep: [
      'מנוחה קטנה... אני כאן מתי שתרצה.',
      'זזז... שומר על הלהבה על אש קטנה.',
      'לילה טוב ורגוע, בלי לחץ.'
    ],
    walk: [
      'בא אליך!',
      'יוצא לטיול קטן.',
      'מגיע מיד!'
    ],
    cheer: [
      'כל הכבוד! זה היה אדיר!',
      'האור שלך מאיר את כל החדר!',
      'איזה יופי של רגע!'
    ]
  },

  // דאגות מוכנות לבחירה מהירה במיני-משחק שריפת דאגות
  quickWorries: [
    'לחץ ממבחן או משימה',
    'פחד לטעות',
    'עייפות ועומס',
    'מחשבה מציקה שלא עוזבת',
    'תחושה שאני לא מספיק טוב'
  ],

  // 5 עולמות / סביבות לפתיחה עם ניצוצות
  worlds: [
    {
      id: 'firefly-forest',
      name: 'יער הגחליליות',
      desc: 'לילה שקט עם גחליליות זהובות.',
      cost: 0,
      preview: ['#101f19', '#1e3c2f', '#f4c86a']
    },
    {
      id: 'crystal-cave',
      name: 'מערת הקריסטלים',
      desc: 'אור טורקיז וסגול מרגיע.',
      cost: 40,
      preview: ['#10182b', '#1d3659', '#6ce5e8']
    },
    {
      id: 'sunset-desert',
      name: 'שקיעה במדבר',
      desc: 'חום רך של נחושת ושמי ערב.',
      cost: 70,
      preview: ['#28141b', '#6b2f2e', '#f39c6b']
    },
    {
      id: 'bloom-garden',
      name: 'גן הפריחה',
      desc: 'גווני לילך, ורוד רך ואור בוקר.',
      cost: 100,
      preview: ['#21152b', '#4d2b57', '#f6a8c7']
    },
    {
      id: 'star-sanctuary',
      name: 'מקדש הכוכבים',
      desc: 'שמי חצות עמוקים וכוכבים מנצנצים.',
      cost: 140,
      preview: ['#090d1f', '#1a2752', '#ffe28a']
    }
  ],

  // קישוטי אווירה שניתן להפעיל יחד עם כל עולם
  decorations: [
    {
      id: 'fireflies',
      name: 'גחליליות מרחפות',
      desc: 'נקודות אור חמות מרחפות ברקע.',
      cost: 0
    },
    {
      id: 'lanterns',
      name: 'פנסים צפים',
      desc: 'פנסי אור עדינים שעולים לאט לשמיים.',
      cost: 35
    },
    {
      id: 'campfire',
      name: 'מדורת גחלים קטנה',
      desc: 'גחלים חמימות בפינת הבמה.',
      cost: 55
    },
    {
      id: 'starfall',
      name: 'כוכבים מנצנצים',
      desc: 'נצנוצי כוכבים עדינים בשמיים.',
      cost: 80
    }
  ],

  // ברכות מוכנות לשליחת מתנה לחבר
  giftTemplates: [
    'שולח לך ניצוץ של אור ורוגע ליום טוב!',
    'מאמין בך! הנה חיזוק קטן מהדרקון שלי לשלך.',
    'קח נשימה עמוקה - אתה עושה עבודה מדהימה!',
    'שיהיה לך יום מלא קסם, צחוק ואומץ.'
  ]
};
