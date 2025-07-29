
"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import Cropper from "cropperjs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { Camera, Upload, CropIcon, FileDown, RefreshCw, Loader2, AlertCircle, Zap, ZapOff, SwitchCamera } from "lucide-react";
import { jsPDF } from "jspdf";
import 'cropperjs/dist/cropper.css';
import { db, storage, isFirebaseConfigured } from "@/lib/firebase";
import { addDoc, collection } from "firebase/firestore";
import { ref, uploadString, getDownloadURL } from "firebase/storage";

export default function Home() {
  const { toast } = useToast();
  const [imgSrc, setImgSrc] = useState("");
  const [croppedImageUrl, setCroppedImageUrl] = useState<string | null>(null);
  
  const [step, setStep] = useState<"select" | "crop" | "download">("select");
  const [isLoading, setIsLoading] = useState(false);
  const [isWebcamOpen, setIsWebcamOpen] = useState(false);
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [currentCamera, setCurrentCamera] = useState<string | undefined>(undefined);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const cropperRef = useRef<Cropper | null>(null);

  const stopActiveStream = () => {
    if(activeStream) {
        activeStream.getTracks().forEach(track => track.stop());
        setActiveStream(null);
        setTorchOn(false);
        setTorchSupported(false);
    }
  }

  const startStream = async (deviceId?: string) => {
    stopActiveStream();
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = devices.filter(device => device.kind === 'videoinput');
      setCameraDevices(videoDevices);

      let stream: MediaStream;
      if (deviceId) {
        stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } } });
        setCurrentCamera(deviceId);
      } else {
        const rearCamera = videoDevices.find(device => device.label.toLowerCase().includes('back') || device.label.toLowerCase().includes('rear'));
        const preferredDeviceId = rearCamera ? rearCamera.deviceId : videoDevices[0]?.deviceId;
        stream = await navigator.mediaDevices.getUserMedia({ video: preferredDeviceId ? { deviceId: { exact: preferredDeviceId } } : true });
        setCurrentCamera(preferredDeviceId);
      }

      setHasCameraPermission(true);
      setActiveStream(stream);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      const [track] = stream.getVideoTracks();
      // @ts-ignore
      const capabilities = track.getCapabilities();
      if (capabilities.torch) {
        setTorchSupported(true);
      } else {
        setTorchSupported(false);
      }
    } catch (error) {
      console.error('Error accessing camera:', error);
      setHasCameraPermission(false);
      toast({
        variant: 'destructive',
        title: 'Camera Access Denied',
        description: 'Please enable camera permissions in your browser settings.',
      });
      setIsWebcamOpen(false);
    }
  };
  
  useEffect(() => {
    if (isWebcamOpen) {
        startStream(currentCamera);
    } else {
        stopActiveStream();
    }
     // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWebcamOpen]);

   useEffect(() => {
    if (imgSrc && imgRef.current && step === 'crop') {
      if (cropperRef.current) {
        cropperRef.current.destroy();
      }
      const cropper = new Cropper(imgRef.current, {
        viewMode: 1,
        responsive: true,
        autoCropArea: 0.8,
        background: false,
        movable: true,
        scalable: true,
        zoomable: true,
        // Cropper.js does not support freeform quadrilateral cropping.
        // The settings below provide maximum flexibility for rectangular cropping.
        // Users can drag corners and sides freely.
        dragMode: 'crop', 
      });
      cropperRef.current = cropper;
    }

    return () => {
      if (cropperRef.current) {
        cropperRef.current.destroy();
        cropperRef.current = null;
      }
    };
  }, [imgSrc, step]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      if (!file.type.startsWith('image/')) {
        toast({
          variant: 'destructive',
          title: 'Invalid File Type',
          description: 'Please upload an image file.',
        });
        return;
      }
      const reader = new FileReader();
      reader.addEventListener("load", () => {
        setImgSrc(reader.result?.toString() || "");
        setStep("crop");
      });
      reader.readAsDataURL(file);
    }
  };

  const startWebcam = () => {
    setIsWebcamOpen(true);
  };

  const captureFromWebcam = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg");
      setImgSrc(dataUrl);
      setStep("crop");
      stopWebcam();
    }
  };

  const stopWebcam = () => {
    stopActiveStream();
    setIsWebcamOpen(false);
    setHasCameraPermission(null);
  };

  const switchCamera = () => {
    if (cameraDevices.length > 1) {
      const currentIndex = cameraDevices.findIndex(device => device.deviceId === currentCamera);
      const nextIndex = (currentIndex + 1) % cameraDevices.length;
      const nextDevice = cameraDevices[nextIndex];
      setCurrentCamera(nextDevice.deviceId);
      startStream(nextDevice.deviceId);
    }
  };

  const toggleTorch = async () => {
    if (activeStream && torchSupported) {
      const [track] = activeStream.getVideoTracks();
      try {
        await track.applyConstraints({
          // @ts-ignore
          advanced: [{ torch: !torchOn }],
        });
        setTorchOn(!torchOn);
      } catch (error) {
        console.error("Error toggling torch:", error);
        toast({
          variant: "destructive",
          title: "Torch Error",
          description: "Could not toggle the flashlight.",
        });
      }
    }
  };


  const handleCrop = () => {
      if (!cropperRef.current) {
         toast({
          variant: "destructive",
          title: "Cropper not initialized",
          description: "Please wait for the cropper to load.",
        });
        return;
      }
      
      const croppedCanvas = cropperRef.current.getCroppedCanvas();
      if (croppedCanvas) {
          const croppedDataUrl = croppedCanvas.toDataURL('image/jpeg', 0.95);
          setCroppedImageUrl(croppedDataUrl);
          setStep("download");
      } else {
        toast({
          variant: "destructive",
          title: "Crop Error",
          description: "Could not get the cropped canvas.",
        });
      }
  };

  const handleDownloadAndSave = async () => {
    if (!croppedImageUrl) return;
    setIsLoading(true);

    const fileName = `pic2pdf_${Date.now()}`;

    // PDF Generation
    const pdf = new jsPDF();
    const img = new window.Image();
    img.src = croppedImageUrl;
    img.onload = async () => {
        const imgWidth = img.width;
        const imgHeight = img.height;
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const ratio = Math.min(pdfWidth / imgWidth, pdfHeight / imgHeight);
        const newImgWidth = imgWidth * ratio;
        const newImgHeight = imgHeight * ratio;
        const x = (pdfWidth - newImgWidth) / 2;
        const y = (pdfHeight - newImgHeight) / 2;
        pdf.addImage(croppedImageUrl, "JPEG", x, y, newImgWidth, newImgHeight);
        pdf.save(`${fileName}.pdf`);

        // Firebase Upload
        if (isFirebaseConfigured) {
            try {
                const storageRef = ref(storage, `images/${fileName}.jpg`);
                const uploadResult = await uploadString(storageRef, croppedImageUrl, 'data_url');
                const downloadURL = await getDownloadURL(uploadResult.ref);
                
                await addDoc(collection(db, "images"), {
                    imageUrl: downloadURL,
                    createdAt: new Date(),
                    fileName: `${fileName}.jpg`,
                    user: "anonymous" 
                });

                toast({
                    title: "Success!",
                    description: "PDF downloaded and image saved to the cloud.",
                });
            } catch (error) {
                console.error("Firebase error:", error);
                toast({
                    variant: "destructive",
                    title: "Cloud Save Error",
                    description: "Failed to save the image to the cloud.",
                });
            }
        } else {
             toast({
                title: "PDF Downloaded",
                description: "Firebase is not configured, skipping cloud save.",
            });
        }
        setIsLoading(false);
    };
  };

  const reset = () => {
    setImgSrc("");
    setCroppedImageUrl(null);
    setIsLoading(false);
    setStep("select");
    if(isWebcamOpen) stopWebcam();
  };
  
  const renderStep = () => {
    switch (step) {
      case "select":
        return (
          <>
            <CardHeader>
              <CardTitle className="text-2xl font-bold tracking-tight text-center">Pic2PDF</CardTitle>
              <CardDescription className="text-center">
                Capture a photo or upload an image to convert to PDF.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col sm:flex-row items-center justify-center gap-4 p-6">
                <Button size="lg" onClick={startWebcam}>
                    <Camera className="mr-2" />
                    Use Webcam
                </Button>
                <Input id="picture" type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                <Button size="lg" asChild>
                    <label htmlFor="picture" className="cursor-pointer">
                        <Upload className="mr-2" />
                        Upload Image
                    </label>
                </Button>
            </CardContent>
            {isWebcamOpen && (
                <CardFooter className="flex flex-col gap-4">
                    <div className="w-full max-w-md rounded-lg overflow-hidden border-2 border-primary">
                        <video ref={videoRef} autoPlay playsInline muted className="w-full h-auto" />
                    </div>
                    {hasCameraPermission === false && (
                         <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>Camera Access Denied</AlertTitle>
                            <AlertDescription>
                                Please allow camera access in your browser settings to use this feature.
                            </AlertDescription>
                        </Alert>
                    )}
                    {hasCameraPermission === true && (
                        <div className="flex flex-wrap justify-center gap-4">
                            <Button onClick={captureFromWebcam} className="bg-accent hover:bg-accent/90">Capture Photo</Button>
                            {cameraDevices.length > 1 && (
                                <Button onClick={switchCamera} variant="outline" size="icon" title="Switch Camera">
                                    <SwitchCamera />
                                </Button>
                            )}
                             {torchSupported && (
                                <Button onClick={toggleTorch} variant="outline" size="icon" title={torchOn ? "Turn Flashlight Off" : "Turn Flashlight On"}>
                                    {torchOn ? <ZapOff /> : <Zap />}
                                </Button>
                            )}
                            <Button variant="outline" onClick={stopWebcam}>Cancel</Button>
                        </div>
                    )}
                </CardFooter>
            )}
            {!isFirebaseConfigured && (
                <CardFooter>
                    <Alert variant="default" className="bg-blue-50 border-blue-200 w-full">
                        <AlertCircle className="h-4 w-4 text-blue-700" />
                        <AlertTitle>Firebase Not Configured</AlertTitle>
                        <AlertDescription>
                        To enable cloud storage, create a `.env.local` file with your Firebase project configuration.
                        </AlertDescription>
                    </Alert>
                </CardFooter>
            )}
          </>
        );
      case "crop":
        return (
          <>
            <CardHeader>
              <CardTitle className="text-2xl font-bold tracking-tight text-center">Crop Your Image</CardTitle>
              <CardDescription className="text-center">Adjust the box to select the area to crop.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4">
               <div className="max-h-[60vh] w-full">
                  <img
                    ref={imgRef}
                    alt="Crop me"
                    src={imgSrc}
                    style={{ display: 'block', maxWidth: '100%' }}
                  />
                </div>
            </CardContent>
            <CardFooter className="flex justify-center gap-4">
              <Button onClick={handleCrop} size="lg">
                <CropIcon className="mr-2" />
                Crop Image
              </Button>
              <Button onClick={reset} variant="outline" size="lg">
                <RefreshCw className="mr-2" />
                Start Over
              </Button>
            </CardFooter>
          </>
        );
      case "download":
        return (
           <>
            <CardHeader>
              <CardTitle className="text-2xl font-bold tracking-tight text-center">Ready to Go!</CardTitle>
              <CardDescription className="text-center">Here is your cropped image. Download it as a PDF.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4">
                {croppedImageUrl && (
                    <Image
                    alt="Cropped preview"
                    src={croppedImageUrl}
                    width={400}
                    height={300}
                    className="rounded-lg border shadow-md object-contain max-h-[50vh]"
                    />
                )}
            </CardContent>
            <CardFooter className="flex justify-center gap-4">
                <Button onClick={handleDownloadAndSave} size="lg" disabled={isLoading} className="bg-accent hover:bg-accent/90">
                    {isLoading ? <Loader2 className="mr-2 animate-spin" /> : <FileDown className="mr-2" />}
                    {isFirebaseConfigured ? 'Download & Save' : 'Download PDF'}
                </Button>
                <Button onClick={reset} variant="outline" size="lg">
                    <RefreshCw className="mr-2" />
                    Start Over
                </Button>
            </CardFooter>
           </>
        );
    }
  }

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-background p-4 sm:p-6 md:p-8">
      <Card className="w-full max-w-2xl shadow-2xl relative">
        <div className="absolute top-2 right-2 text-xs text-muted-foreground bg-background/50 px-2 py-1 rounded">
          Created by :- T.H.R Tharaka, NPE PS
        </div>
        {renderStep()}
      </Card>
      <canvas ref={canvasRef} className="hidden" />
    </main>
  );
}
