import { FlixHQ } from './flixhq/flixhq';
import { createFlixHQ } from './flixhq/create-flixhq';
import { MultiMovies } from './multimovies/multimovies';
import { createMultiMovies } from './multimovies/create-multimovies';
import { NetflixMirror, PrimeMirror, DisneyMirror } from './netflixmirror/netflixmirror';
import { createNetflixMirror, createPrimeMirror, createDisneyMirror } from './netflixmirror/create-netflixmirror';
import { MultiStream } from './multistream/multistream';
import { createMultiStream } from './multistream/create-multistream';
import { Soap2day } from './soap2day/soap2day';
import { createSoap2day } from './soap2day/create-soap2day';
import { VegaMovies } from './vegamovies/vegamovies';
import { createVegaMovies } from './vegamovies/create-vegamovies';
import { VidPlay } from './vidplay/vidplay';
import { createVidplay } from './vidplay/create-vidplay';

export const MOVIES = {
  FlixHQ,
  createFlixHQ,
  MultiMovies,
  NetflixMirror,
  PrimeMirror,
  DisneyMirror,
  VegaMovies,
  MultiStream,
  Soap2day,
  createSoap2day,
  VidPlay,
  createVidplay,
  createMultiMovies,
  createNetflixMirror,
  createPrimeMirror,
  createDisneyMirror,
  createVegaMovies,
  createMultiStream,
};
