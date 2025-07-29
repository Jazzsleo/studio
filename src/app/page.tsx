
"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import Cropper from "cropperjs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Camera, Upload, CropIcon, FileDown, RefreshCw, Loader2, AlertCircle, Zap, ZapOff, SwitchCamera, Trash2, FileCheck2 } from "lucide-react";
import { jsPDF } from "jspdf";
import 'cropperjs/dist/cropper.css';
import { db, storage, isFirebaseConfigured } from "@/lib/firebase";
import { addDoc, collection } from "firebase/firestore";
import { ref, uploadString, getDownloadURL } from "firebase/storage";

interface ImageFile {
  id: string;
  originalSrc: string;
  croppedSrc: string | null;
  name: string;
}

export default function Home() {
  const { toast } = useToast();
  const [imageList, setImageList] = useState<ImageFile[]>([]);
  const [currentCroppingImage, setCurrentCroppingImage] = useState<ImageFile | null>(null);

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
       const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

      const constraints: MediaStreamConstraints = {
        video: {}
      };

      if (deviceId) {
        (constraints.video as MediaTrackConstraints).deviceId = { exact: deviceId };
      } else if (isMobile) {
        (constraints.video as MediaTrackConstraints).facingMode = { ideal: 'environment' };
      }

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const currentTrack = stream.getVideoTracks()[0];
      const currentDeviceId = currentTrack.getSettings().deviceId;
      
      setHasCameraPermission(true);
      setActiveStream(stream);
      setCurrentCamera(currentDeviceId);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }

      // Check for torch/flashlight support
      if ('ImageCapture' in window) {
        try {
          const imageCapture = new ImageCapture(currentTrack);
          const photoCapabilities = await imageCapture.getPhotoCapabilities();
          if (photoCapabilities.torch) {
            setTorchSupported(true);
          }
        } catch (e) {
          console.error("Could not get photo capabilities:", e)
          setTorchSupported(false);
        }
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
    if (currentCroppingImage && imgRef.current) {
      if (cropperRef.current) {
        cropperRef.current.destroy();
      }
      const cropper = new Cropper(imgRef.current, {
        viewMode: 1,
        dragMode: 'crop',
        responsive: true,
        autoCropArea: 0.8,
        background: false,
        movable: true,
        scalable: true,
        zoomable: true,
      });
      cropperRef.current = cropper;
    }

    return () => {
      if (cropperRef.current) {
        cropperRef.current.destroy();
        cropperRef.current = null;
      }
    };
  }, [currentCroppingImage]);
  
  const addImagesToList = (files: File[]) => {
    const newImages: ImageFile[] = [];
    let invalidFiles = false;
    
    Array.from(files).forEach(file => {
      if (!file.type.startsWith('image/')) {
        invalidFiles = true;
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
          const newImage: ImageFile = {
              id: `${file.name}-${Date.now()}`,
              originalSrc: reader.result?.toString() || "",
              croppedSrc: null,
              name: file.name,
          };
          newImages.push(newImage);
          if(newImages.length === files.length) {
              setImageList(prev => [...prev, ...newImages]);
          }
      };
      reader.readAsDataURL(file);
    });

    if (invalidFiles) {
        toast({
          variant: 'destructive',
          title: 'Invalid File Type',
          description: 'One or more selected files were not images.',
        });
    }
  }


  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addImagesToList(Array.from(e.target.files));
      e.target.value = ''; // Reset input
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
      
      const newImage: ImageFile = {
        id: `webcam-${Date.now()}`,
        originalSrc: dataUrl,
        croppedSrc: null,
        name: `capture-${Date.now()}.jpg`,
      };
      setImageList(prev => [...prev, newImage]);
      toast({ title: "Image Captured!", description: "It has been added to your gallery."});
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
      startStream(nextDevice.deviceId);
    }
  };

  const toggleTorch = async () => {
    if (activeStream && 'ImageCapture' in window) {
      const [track] = activeStream.getVideoTracks();
      const imageCapture = new ImageCapture(track);
      try {
        const photoCapabilities = await imageCapture.getPhotoCapabilities();
        if(photoCapabilities.torch) {
            await track.applyConstraints({
              // @ts-ignore
              advanced: [{ torch: !torchOn }],
            });
            setTorchOn(!torchOn);
        } else {
             toast({ variant: "destructive", title: "Torch Not Supported" });
        }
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
      if (!cropperRef.current || !currentCroppingImage) {
        toast({
          variant: "destructive",
          title: "Error",
          description: "Cropper or image not available.",
        });
        return;
      }
      
      const croppedCanvas = cropperRef.current.getCroppedCanvas();
      if (croppedCanvas) {
          const croppedDataUrl = croppedCanvas.toDataURL('image/jpeg', 0.95);
          setImageList(imageList.map(img => 
              img.id === currentCroppingImage.id ? { ...img, croppedSrc: croppedDataUrl } : img
          ));
          setCurrentCroppingImage(null);
      } else {
        toast({
          variant: "destructive",
          title: "Crop Error",
          description: "Could not get the cropped canvas.",
        });
      }
  };

  const generateMultiPagePdf = async () => {
    const croppedImages = imageList.filter(img => img.croppedSrc);
    if (croppedImages.length === 0) {
        toast({ variant: 'destructive', title: 'No Cropped Images', description: 'Please crop at least one image before generating a PDF.' });
        return;
    }

    setIsLoading(true);
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();

    for (let i = 0; i < croppedImages.length; i++) {
        const imageFile = croppedImages[i];
        if (i > 0) {
            pdf.addPage();
        }
        
        const img = new window.Image();
        img.src = imageFile.croppedSrc!;
        
        await new Promise<void>((resolve) => {
            img.onload = () => {
                const imgWidth = img.width;
                const imgHeight = img.height;
                const ratio = Math.min((pdfWidth - 10) / imgWidth, (pdfHeight - 10) / imgHeight);
                const newImgWidth = imgWidth * ratio;
                const newImgHeight = imgHeight * ratio;
                const x = (pdfWidth - newImgWidth) / 2;
                const y = (pdfHeight - newImgHeight) / 2;
                pdf.addImage(imageFile.croppedSrc!, "JPEG", x, y, newImgWidth, newImgHeight);
                resolve();
            }
        });
    }
    
    const fileName = `pic2pdf_gallery_${Date.now()}`;
    pdf.save(`${fileName}.pdf`);

    if (isFirebaseConfigured && db && storage) {
        try {
            const pdfDataUri = pdf.output('datauristring');
            const storageRef = ref(storage, `pdfs/${fileName}.pdf`);
            const uploadResult = await uploadString(storageRef, pdfDataUri, 'data_url');
            const downloadURL = await getDownloadURL(uploadResult.ref);
            
            await addDoc(collection(db, "pdfs"), {
                pdfUrl: downloadURL,
                createdAt: new Date(),
                fileName: `${fileName}.pdf`,
                user: "anonymous",
                pageCount: croppedImages.length
            });

            toast({
                title: "Success!",
                description: "PDF downloaded and saved to the cloud.",
            });
        } catch (error) {
            console.error("Firebase error:", error);
            toast({
                variant: "destructive",
                title: "Cloud Save Error",
                description: "Failed to save the PDF to the cloud.",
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

  const removeImage = (id: string) => {
    setImageList(imageList.filter(img => img.id !== id));
  };
  
  const reset = () => {
    setImageList([]);
    setCurrentCroppingImage(null);
    setIsLoading(false);
    if(isWebcamOpen) stopWebcam();
  };

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-background p-4 sm:p-6 md:p-8">
      <Card className="w-full max-w-4xl shadow-2xl relative">
        <CardHeader>
            <CardTitle className="text-2xl font-bold tracking-tight text-center">Pic2PDF - Multi-Image</CardTitle>
            <CardDescription className="text-center">
                Capture or upload multiple images, crop them, and combine into a single PDF.
            </CardDescription>
        </CardHeader>
        
        {isWebcamOpen ? (
             <CardContent className="flex flex-col gap-4 items-center">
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
                        <Button variant="outline" onClick={stopWebcam}>Close Camera</Button>
                    </div>
                )}
            </CardContent>
        ) : (
            <CardContent className="flex flex-col sm:flex-row items-center justify-center gap-4 p-6">
                <Button size="lg" onClick={startWebcam}>
                    <Camera className="mr-2" />
                    Use Webcam
                </Button>
                <Input id="picture" type="file" accept="image/*" onChange={handleFileChange} className="hidden" multiple />
                <Button size="lg" asChild>
                    <label htmlFor="picture" className="cursor-pointer">
                        <Upload className="mr-2" />
                        Upload Images
                    </label>
                </Button>
            </CardContent>
        )}

        {imageList.length > 0 && (
            <CardContent>
                <h3 className="text-xl font-semibold text-center mb-4">Image Gallery</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {imageList.map(image => (
                        <div key={image.id} className="relative group border rounded-md overflow-hidden">
                           <Image
                             alt={image.name}
                             src={image.croppedSrc || image.originalSrc}
                             width={150}
                             height={150}
                             className="object-cover w-full h-full"
                           />
                           {image.croppedSrc && <FileCheck2 className="absolute top-1 right-1 h-5 w-5 text-green-500 bg-white rounded-full p-1" />}
                           <div className="absolute inset-0 bg-black bg-opacity-50 flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity gap-2">
                               <Button size="sm" onClick={() => setCurrentCroppingImage(image)}>
                                   <CropIcon className="mr-2 h-4 w-4"/> Crop
                               </Button>
                               <Button size="sm" variant="destructive" onClick={() => removeImage(image.id)}>
                                   <Trash2 className="mr-2 h-4 w-4"/> Delete
                               </Button>
                           </div>
                        </div>
                    ))}
                </div>
            </CardContent>
        )}
        
        <CardFooter className="flex flex-col sm:flex-row justify-center gap-4 pt-6">
            {imageList.filter(img => img.croppedSrc).length > 0 && (
                 <Button onClick={generateMultiPagePdf} size="lg" disabled={isLoading} className="bg-accent hover:bg-accent/90">
                    {isLoading ? <Loader2 className="mr-2 animate-spin" /> : <FileDown className="mr-2" />}
                    Generate & Save PDF
                </Button>
            )}
            {imageList.length > 0 && (
                 <Button onClick={reset} variant="outline" size="lg">
                    <RefreshCw className="mr-2" />
                    Reset All
                </Button>
            )}
        </CardFooter>

        {!isFirebaseConfigured && imageList.length > 0 && (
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
      </Card>
      
      <Dialog open={!!currentCroppingImage} onOpenChange={() => setCurrentCroppingImage(null)}>
        <DialogContent className="max-w-4xl">
           <DialogHeader>
                <DialogTitle>Crop Your Image</DialogTitle>
           </DialogHeader>
           <div className="max-h-[70vh] w-full mt-4">
              <img
                ref={imgRef}
                alt="Crop me"
                src={currentCroppingImage?.originalSrc}
                style={{ display: 'block', maxWidth: '100%' }}
              />
           </div>
           <DialogFooter className="mt-4">
              <Button onClick={() => setCurrentCroppingImage(null)} variant="outline">Cancel</Button>
              <Button onClick={handleCrop}><CropIcon className="mr-2 h-4 w-4"/> Apply Crop</Button>
           </DialogFooter>
        </DialogContent>
      </Dialog>
      
      <p id="credit">Created by :- T.H.R Tharaka, NPE PS</p>
      <canvas ref={canvasRef} className="hidden" />
    </main>
  );
}

    