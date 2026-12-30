import LandingExperience from "@/components/landing/LandingExperience";
import { Suspense } from "react";
import Loading from "./loading";

export default function HomePage() {
  return (

    <Suspense fallback={<Loading/>}>
        <LandingExperience />
    </Suspense>
  
  );
}
