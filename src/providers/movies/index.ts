import { FlixHQ } from './flixhq/flixhq';
import { createFlixHQ } from './flixhq/create-flixhq';
import { MultiMovies } from './multimovies/multimovies';
import { createMultiMovies } from './multimovies/create-multimovies';
import { NetflixMirror, PrimeMirror, DisneyMirror } from './netflixmirror/netflixmirror';
import { createNetflixMirror, createPrimeMirror, createDisneyMirror } from './netflixmirror/create-netflixmirror';
import { MultiStream } from './multistream/multistream';
import { createMultiStream } from './multistream/create-multistream';
import { VegaMovies } from './vegamovies/vegamovies';
import { createVegaMovies } from './vegamovies/create-vegamovies';
import { OpenDir } from './opendir/opendir';
import { createOpenDir } from './opendir/create-opendir';
import { LookMovie } from './lookmovie/lookmovie';
import { createLookMovie } from './lookmovie/create-lookmovie';

export const MOVIES = {
  FlixHQ,
  createFlixHQ,
  OpenDir,
  createOpenDir,
  LookMovie,
  createLookMovie,
  MultiMovies,
  NetflixMirror,
  PrimeMirror,
  DisneyMirror,
  VegaMovies,
  MultiStream,
  createMultiMovies,
  createNetflixMirror,
  createPrimeMirror,
  createDisneyMirror,
  createVegaMovies,
  createMultiStream,
};
