/**
 * InputVoice — Web Speech API voice input for hands-free commands.
 * Follows the same enable/disable pattern as InputPads.
 */

const SpeechRecognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

const ERROR_MESSAGES = {
  'not-allowed': 'Microphone access denied. Allow mic in browser settings.',
  'no-speech': 'No speech detected. Try again.',
  'audio-capture': 'No microphone found. Check your audio devices.',
  'network': 'Network error during speech recognition.',
  'aborted': 'Speech recognition was cancelled.',
};

export class InputVoice {
  static isSupported() {
    return !!SpeechRecognition;
  }

  constructor({ onCommand, onTranscript, onStateChange, onError }) {
    this._onCommand = onCommand;
    this._onTranscript = onTranscript;
    this._onStateChange = onStateChange;
    this._onError = onError;
    this._enabled = true;
    this._recognition = null;
    this._finalResult = '';
  }

  startListening() {
    if (!this._enabled || !SpeechRecognition) return;
    if (this._recognition) return; // already listening

    this._finalResult = '';
    const rec = new SpeechRecognition();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onstart = () => {
      this._onStateChange('listening');
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          this._finalResult = transcript;
        } else {
          interim += transcript;
        }
      }
      this._onTranscript(this._finalResult || interim);
    };

    rec.onerror = (event) => {
      const message = ERROR_MESSAGES[event.error] || `Speech error: ${event.error}`;
      this._onError(message);
    };

    rec.onend = () => {
      this._recognition = null;
      if (this._finalResult.trim()) {
        this._onCommand(this._finalResult.trim());
      }
      this._onStateChange('idle');
    };

    this._recognition = rec;
    rec.start();
  }

  stopListening() {
    if (this._recognition) {
      this._recognition.stop();
    }
  }

  enable() {
    this._enabled = true;
  }

  disable() {
    this._enabled = false;
    this.stopListening();
  }
}
