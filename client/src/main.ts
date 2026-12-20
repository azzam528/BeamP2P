import './styles.css';
import { BeamAppController } from './app/controller.ts';

const mount = document.getElementById('app');
if (!mount) {
  throw new Error('Elemen root #app tidak ditemukan.');
}

new BeamAppController(mount);
