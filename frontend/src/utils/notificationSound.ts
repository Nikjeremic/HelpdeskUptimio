const SOUND_SRC = '/notification-sound.mp3';

let audio: HTMLAudioElement | null = null;

const getAudio = () => {
  if (!audio) {
    audio = new Audio(SOUND_SRC);
    audio.preload = 'auto';
  }
  return audio;
};

export const playNotificationSound = () => {
  try {
    const sound = getAudio();
    sound.currentTime = 0;
    const playPromise = sound.play();
    if (playPromise) {
      playPromise.catch((error) => {
        console.warn('Notification sound could not be played', error);
      });
    }
  } catch (error) {
    console.warn('Notification sound could not be played', error);
  }
};
