import { type Pushwoosh } from './core/Pushwoosh';
import { ElementPicker } from './widgets/ElementPicker/ElementPicker';

const globalPW: Pushwoosh = (globalThis as any).Pushwoosh;

try {
  const request = globalPW.elementPickerRequest;
  if (request) {
    new ElementPicker(request, () => globalPW.initParams?.applicationCode ?? '').run();
  }
} catch (error) {
  console.error('Error during Pushwoosh element picker initialization:', error);
}
