// Plays a 16 kHz mono file into the virtual phone's microphone.
import grpc from "@grpc/grpc-js";import loader from "@grpc/proto-loader";import {readFileSync} from "node:fs";
const def=loader.loadSync(process.argv[3]+"/emulator_controller.proto",{includeDirs:[process.argv[3]]});
const C=grpc.loadPackageDefinition(def).android.emulation.control.EmulatorController;
const c=new C("127.0.0.1:8554",grpc.credentials.createInsecure());
const pcm=readFileSync(process.argv[2]);const t0=Date.now();
await new Promise((ok,no)=>{const s=c.injectAudio((e)=>e?no(e):ok());const n=640;let i=0;
 const step=()=>{while(i<pcm.length){if((i/32)>(Date.now()-t0)+200)return setTimeout(step,20);const more=s.write({format:{samplingRate:16000,channels:"Mono",format:"AUD_FMT_S16",mode:"MODE_UNSPECIFIED"},timestamp:String(Date.now()*1000),audio:pcm.subarray(i,i+n)});i+=n;if(!more)return s.once("drain",step)}s.end()};step();});
console.log("played",Math.round((Date.now()-t0)/1000)+"s");process.exit(0);
