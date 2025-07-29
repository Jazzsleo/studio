"use client";

import { useState, useRef, type ReactNode } from "react";
import Image from "next/image";
import ReactCrop, { type Crop, centerCrop, makeAspectCrop } from "react-image-crop";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { Camera, Upload, CropIcon, FileDown, RefreshCw, Loader2, AlertCircle } from "lucide-react";
import { jsPDF } from "jspdf";
import 'react-image-crop/dist/ReactCrop.css';
import { db, storage, isFirebaseConfigured } from "@/lib/firebase";
import { addDoc, collection } from "firebase/firestore";
import { ref, uploadString, getDownloadURL } from "firebase/storage";

function centerAspectCrop(
  mediaWidth: number,
  mediaHeight: number,
  aspect: number
): Crop {
  return centerCrop(
    makeAspectCrop(
      {
        unit: '%',
        width: 90,
      },
      aspect,
      mediaWidth,
      mediaHeight
    ),
    mediaWidth,
    mediaHeight
  );
}

export default function Home() {
  const { toast } = useToast();
  const [imgSrc, setImgSrc] = useState("");
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<Crop>();
  const [aspect, setAspect] = useState<number | undefined>(16 / 9);
  const [croppedImageUrl, setCroppedImageUrl] = useState<string | null>(null);
  
  const [step, setStep] = useState<"select" | "crop" | "download">("select");
  const [isLoading, setIsLoading] = useState(false);
  const [isWebcamOpen, setIsWebcamOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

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
      setCrop(undefined); // Makes crop preview update between images.
      const reader = new FileReader();
      reader.addEventListener("load", () =>
        setImgSrc(reader.result?.toString() || "")
      );
      reader.readAsDataURL(e.target.files[0]);
      setStep("crop");
    }
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setIsWebcamOpen(true);
    } catch (error) {
      console.error("Error accessing webcam:", error);
      toast({
        variant: "destructive",
        title: "Webcam Error",
        description: "Could not access webcam. Please check permissions.",
      });
    }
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
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsWebcamOpen(false);
  };

  function onImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const { width, height } = e.currentTarget;
    const newCrop = centerAspectCrop(width, height, aspect || 1);
    setCrop(newCrop);
    setCompletedCrop(newCrop); // Set initial crop
  }

  const getCroppedImg = (image: HTMLImageElement, crop: Crop, canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No 2d context');
    }

    const scaleX = image.naturalWidth / image.width;
    const scaleY = image.naturalHeight / image.height;
    const pixelRatio = window.devicePixelRatio;
    
    canvas.width = Math.floor(crop.width * scaleX * pixelRatio);
    canvas.height = Math.floor(crop.height * scaleY * pixelRatio);

    ctx.scale(pixelRatio, pixelRatio);
    ctx.imageSmoothingQuality = 'high';

    const cropX = crop.x * scaleX;
    const cropY = crop.y * scaleY;

    ctx.drawImage(
      image,
      cropX,
      cropY,
      crop.width * scaleX,
      crop.height * scaleY,
      0,
      0,
      crop.width * scaleX,
      crop.height * scaleY
    );
    
    return canvas.toDataURL('image/jpeg', 0.9);
  };
  
  const handleCrop = () => {
      if (completedCrop?.width && completedCrop?.height && imgRef.current && canvasRef.current) {
          const croppedDataUrl = getCroppedImg(imgRef.current, completedCrop, canvasRef.current);
          setCroppedImageUrl(croppedDataUrl);
          setStep("download");
      }
  };

  const handleDownloadAndSave = async () => {
    if (!croppedImageUrl) return;
    setIsLoading(true);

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
        pdf.save("pic2pdf_converted.pdf");

        // Firebase Upload
        if (isFirebaseConfigured) {
            try {
                const storageRef = ref(storage, `images/${Date.now()}.jpg`);
                const uploadResult = await uploadString(storageRef, croppedImageUrl, 'data_url');
                const downloadURL = await getDownloadURL(uploadResult.ref);
                
                await addDoc(collection(db, "images"), {
                    imageUrl: downloadURL,
                    createdAt: new Date(),
                    // In a real app, you would save user information here.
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
    setCrop(undefined);
    setCompletedCrop(undefined);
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
              <CardTitle className="text-center font-headline">Pic2PDF</CardTitle>
              <CardDescription className="text-center">
                Capture a photo or upload an image to convert to PDF.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col sm:flex-row items-center justify-center gap-4 p-6">
                <Button size="lg" onClick={startWebcam} className="bg-primary hover:bg-primary/90 text-primary-foreground w-full sm:w-auto">
                    <Camera className="mr-2 h-5 w-5" />
                    Use Webcam
                </Button>
                <Input id="picture" type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                <Button size="lg" asChild className="w-full sm:w-auto">
                    <label htmlFor="picture" className="cursor-pointer">
                        <Upload className="mr-2 h-5 w-5" />
                        Upload Image
                    </label>
                </Button>
            </CardContent>
            {isWebcamOpen && (
                <CardFooter className="flex flex-col gap-4">
                    <div className="w-full max-w-md rounded-lg overflow-hidden border">
                        <video ref={videoRef} autoPlay playsInline className="w-full h-auto" />
                    </div>
                    <div className="flex gap-4">
                        <Button onClick={captureFromWebcam} className="bg-accent hover:bg-accent/90">Capture</Button>
                        <Button variant="outline" onClick={stopWebcam}>Cancel</Button>
                    </div>
                </CardFooter>
            )}
            {!isFirebaseConfigured && (
                <CardFooter>
                    <Alert variant="default" className="bg-blue-50 border-blue-200">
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
              <CardTitle className="text-center font-headline">Crop Your Image</CardTitle>
              <CardDescription className="text-center">Adjust the selection to crop your image before converting.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4">
              {imgSrc && (
                <ReactCrop
                  crop={crop}
                  onChange={(_, percentCrop) => setCrop(percentCrop)}
                  onComplete={(c) => setCompletedCrop(c)}
                  aspect={aspect}
                  className="max-h-[70vh]"
                >
                  <Image
                    ref={imgRef}
                    alt="Crop me"
                    src={imgSrc}
                    width={800}
                    height={600}
                    onLoad={onImageLoad}
                    className="object-contain"
                  />
                </ReactCrop>
              )}
            </CardContent>
            <CardFooter className="flex justify-center gap-4">
              <Button onClick={handleCrop} size="lg" disabled={!completedCrop?.width}>
                <CropIcon className="mr-2 h-5 w-5" />
                Crop Image
              </Button>
              <Button onClick={reset} variant="outline" size="lg">
                <RefreshCw className="mr-2 h-5 w-5" />
                Start Over
              </Button>
            </CardFooter>
          </>
        );
      case "download":
        return (
           <>
            <CardHeader>
              <CardTitle className="text-center font-headline">Ready to Go!</CardTitle>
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
                    {isLoading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <FileDown className="mr-2 h-5 w-5" />}
                    {isFirebaseConfigured ? 'Download & Save' : 'Download PDF'}
                </Button>
                <Button onClick={reset} variant="outline" size="lg">
                    <RefreshCw className="mr-2 h-5 w-5" />
                    Start Over
                </Button>
            </CardFooter>
           </>
        );
    }
  }

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center p-4 sm:p-6 md:p-8">
      <Card className="w-full max-w-2xl shadow-2xl">
        {renderStep()}
      </Card>
      <canvas ref={canvasRef} className="hidden" />
    </main>
  );
}
